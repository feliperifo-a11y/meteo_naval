#!/usr/bin/env python3
"""Viento a 10 m del modelo ECMWF IFS a 0,1° (≈ 9 km) para la franja costera de Chile → data/ecmwf/

Datos abiertos del ECMWF (licencia CC-BY-4.0) en su repositorio público de AWS. Toma la corrida más reciente
de 00 o 12 UTC que ya publicó el plazo de 120 h y guarda, cada 3 horas hasta 72 h y cada 6 horas hasta 120 h,
la rapidez del viento, su dirección y la ráfaga máxima del período, en la grilla nativa de 0,1° entre 17° S y
57° S y entre 82° W y 66° W. Solo descarga los campos 10u, 10v y 10fg (lectura parcial con el índice).

Cada plazo se escribe como un archivo binario de un byte por valor (data/ecmwf/fXXX.bin); data/ecmwf/indice.json
describe la grilla, la codificación y los plazos. Si la corrida no cambió, no hace nada; si el sitio publicado
ya la tiene, la copia desde ahí. Nunca hace fallar el flujo de trabajo.

Con --extendido descarga de la misma corrida (la de data/ecmwf/indice.json) los plazos de 126 a 240 h cada 6 horas en
data/ecmwf_ext/, con la misma grilla y codificación, para la perspectiva de viento a 10 días. Va en un paso aparte para
no demorar la capa de 0 a 120 h; si el plazo de 240 h aún no está publicado, espera a la próxima ejecución.
"""
import json
import os
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import requests

CARPETA = Path(__file__).resolve().parent.parent / "data" / "ecmwf"
INDICE = CARPETA / "indice.json"
CAB = {"User-Agent": "dashboard-meteo-publico/1.0 (viento ECMWF)"}
BASE = "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com"
NORTE, SUR, OESTE, ESTE = -17.0, -57.0, -82.0, -66.0
PLAZOS = list(range(0, 73, 3)) + list(range(78, 121, 6))
BASE_INDICE = INDICE   # en modo extendido, la corrida se toma de aquí
EXTENDIDO = "--extendido" in sys.argv
if EXTENDIDO:
    CARPETA = CARPETA.parent / "ecmwf_ext"
    INDICE = CARPETA / "indice.json"
    PLAZOS = list(range(126, 241, 6))
VERSION = 1
MS_A_KT = 1.943844
SIN_DATO = 255
# clave, escala (valor = byte / escala)
CAMPOS = [("vel", 1), ("dir", 0.5), ("raf", 1)]


def url(corrida, paso, ext):
    d, h = corrida.strftime("%Y%m%d"), corrida.strftime("%H")
    return f"{BASE}/{d}/{h}z/ifs/0p1/oper/{d}{h}0000-{paso}h-oper-fc-sfc.{ext}"


REGISTRO = []
SESION = requests.Session()


def pedir(u, encabezados=None, timeout=60):
    """GET con reintentos: el repositorio S3 del ECMWF responde 503 (Slow Down) si se le pide demasiado rápido."""
    import time
    espera = 2
    for intento in range(7):
        r = SESION.get(u, headers={**CAB, **(encabezados or {})}, timeout=timeout)
        if r.status_code not in (429, 500, 502, 503, 504):
            r.raise_for_status()
            return r
        time.sleep(espera)
        espera = min(espera * 2, 40)
    r.raise_for_status()
    return r


def log(*a):
    texto = " ".join(str(x) for x in a)
    REGISTRO.append(texto)
    print(texto)


def leer(p, defecto):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return defecto


def corrida_completa(ahora, tenemos=""):
    """Corrida completa más reciente. No se retrocede de la que ya está publicada (tenemos): esa se devuelve sin consultar."""
    c0 = ahora.replace(minute=0, second=0, microsecond=0)
    c0 = c0.replace(hour=c0.hour - c0.hour % 12)
    for k in range(4):
        corrida = c0 - timedelta(hours=12 * k)
        if tenemos and corrida.strftime("%Y%m%d%H") <= tenemos:
            return datetime.strptime(tenemos, "%Y%m%d%H").replace(tzinfo=timezone.utc)
        try:
            r = pedir(url(corrida, PLAZOS[-1], "index"), timeout=30)
            if '"10u"' in r.text:
                return corrida
        except Exception:
            pass
    return None


def decodificar(grib):
    """Devuelve (valores, lats, lons) de un mensaje GRIB2; prueba pygrib y luego eccodes (compresión CCSDS)."""
    try:
        import pygrib
        with tempfile.NamedTemporaryFile(suffix=".grb2") as f:
            f.write(grib); f.flush()
            g = pygrib.open(f.name)[1]
            v = np.ma.filled(np.ma.asarray(g.values, dtype=float), np.nan)
            lats, lons = g.latlons()
            return v, lats[:, 0], lons[0, :]
    except Exception as e:
        error = e
    try:
        import eccodes
        h = eccodes.codes_new_from_message(grib)
        try:
            ni, nj = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
            v = eccodes.codes_get_values(h).reshape(nj, ni).astype(float)
            la1, lo1 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees"), eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
            la2, lo2 = eccodes.codes_get(h, "latitudeOfLastGridPointInDegrees"), eccodes.codes_get(h, "longitudeOfLastGridPointInDegrees")
            if lo2 < lo1:
                lo2 += 360
            return v, np.linspace(la1, la2, nj), np.linspace(lo1, lo2, ni)
        finally:
            eccodes.codes_release(h)
    except Exception as e:
        raise RuntimeError(f"no se pudo decodificar el GRIB2 (pygrib: {error}; eccodes: {e})")


def recorte(v, lats, lons):
    lons = ((lons + 180) % 360) - 180
    fi = np.where((lats <= NORTE + 1e-6) & (lats >= SUR - 1e-6))[0]
    fj = np.where((lons >= OESTE - 1e-6) & (lons <= ESTE + 1e-6))[0]
    sub = v[np.ix_(fi, fj)]
    la, lo = lats[fi], lons[fj]
    orden = np.argsort(lo)
    sub, lo = sub[:, orden], lo[orden]
    if la[0] < la[-1]:
        sub, la = sub[::-1], la[::-1]
    sub[np.abs(sub) > 1e6] = np.nan
    return sub, la, lo


def descargar(corrida, paso):
    idx = pedir(url(corrida, paso, "index"), timeout=40)
    partes = {}
    for linea in idx.text.strip().splitlines():
        d = json.loads(linea)
        if d.get("param") in ("10u", "10v", "10fg") and d.get("param") not in partes:
            ini, largo = d["_offset"], d["_length"]
            r = pedir(url(corrida, paso, "grib2"), {"Range": f"bytes={ini}-{ini + largo - 1}"}, timeout=120)
            partes[d["param"]] = r.content
    if "10u" not in partes or "10v" not in partes:
        raise RuntimeError(f"{paso} h: faltan 10u/10v")
    return partes


def codificar(v, escala):
    b = np.full(v.shape, SIN_DATO, dtype=np.uint8)
    ok = np.isfinite(v)
    b[ok] = np.clip(np.rint(v[ok] * escala), 0, SIN_DATO - 1).astype(np.uint8)
    return b


def plazo(corrida, paso, destino=None):
    partes = descargar(corrida, paso)
    u, la, lo = recorte(*decodificar(partes["10u"]))
    v, _, _ = recorte(*decodificar(partes["10v"]))
    vel = np.hypot(u, v) * MS_A_KT
    direc = np.mod(np.degrees(np.arctan2(-u, -v)), 360)  # procedencia
    if "10fg" in partes:
        raf = recorte(*decodificar(partes["10fg"]))[0] * MS_A_KT
    else:
        raf = np.full(vel.shape, np.nan)
    datos = [codificar(vel, 1), codificar(direc, 0.5) % 180, codificar(raf, 1)]
    datos[1][~np.isfinite(direc)] = SIN_DATO
    ((destino or CARPETA) / f"f{paso:03d}.bin").write_bytes(b"".join(x.tobytes() for x in datos))
    return {"lat0": round(float(la[0]), 3), "lon0": round(float(lo[0]), 3), "dlat": round(float(la[1] - la[0]), 4),
            "dlon": round(float(lo[1] - lo[0]), 4), "nlat": int(len(la)), "nlon": int(len(lo))}


def copiar_publicado(clave):
    base = os.environ.get("PUBLICADO", "").rstrip("/")
    if not base:
        return False
    try:
        r = requests.get(f"{base}/data/{CARPETA.name}/indice.json", headers=CAB, timeout=30)
        pub = r.json() if r.ok else {}
        if not pub.get("clave") or (clave and pub["clave"] != clave) or pub.get("version") != VERSION:   # sin clave: cualquiera sirve
            return False
        tam = pub["nlat"] * pub["nlon"] * len(pub["campos"])
        for p in pub["plazos"]:
            b = requests.get(f"{base}/data/{CARPETA.name}/{p['archivo']}", headers=CAB, timeout=60)
            b.raise_for_status()
            if len(b.content) != tam:
                return False
            (CARPETA / p["archivo"]).write_bytes(b.content)
        INDICE.write_text(json.dumps(pub, separators=(",", ":")), encoding="utf-8")
        log(f"Viento ECMWF: {pub['clave']} copiado del sitio publicado ({len(pub['plazos'])} plazos)")
        return True
    except Exception as e:
        log("Viento ECMWF: no se pudo copiar lo publicado:", e)
        return False


def main():
    CARPETA.mkdir(parents=True, exist_ok=True)
    if EXTENDIDO:
        base = leer(BASE_INDICE, {})
        try:
            corrida = datetime.strptime(base["clave"], "%Y%m%d%H").replace(tzinfo=timezone.utc)
            # Primero la copia ya publicada de la misma corrida: así un 503 del ECMWF no borra los días 6 a 10.
            if leer(INDICE, {}).get("clave") != base["clave"] and not copiar_publicado(base["clave"]):
                pedir(url(corrida, PLAZOS[-1], "index"), timeout=30)
        except Exception as e:
            log("Viento ECMWF 126–240 h: sin corrida base o plazo final aún no publicado; se mantiene lo anterior", repr(e)); return
    else:
        # El equipo de cada actualización parte vacío: primero se recupera lo publicado, y solo se busca una corrida más nueva.
        # Así, si el ECMWF no responde, el viento no desaparece ni retrocede.
        if not leer(INDICE, {}).get("clave"):
            copiar_publicado(None)
        corrida = corrida_completa(datetime.now(timezone.utc), leer(INDICE, {}).get("clave") or "")
    if corrida is None:
        log("Viento ECMWF: ninguna corrida completa disponible; se mantiene lo anterior"); return
    clave = corrida.strftime("%Y%m%d%H")
    previo = leer(INDICE, {})
    if not (previo.get("clave") == clave and previo.get("version") == VERSION) and copiar_publicado(clave):
        previo = leer(INDICE, {})
    # Misma corrida: solo se piden los plazos que faltan (el S3 del ECMWF a veces responde 503 y deja huecos).
    tenia = [p for p in previo.get("plazos", []) if (CARPETA / p["archivo"]).exists()] \
        if previo.get("clave") == clave and previo.get("version") == VERSION else []
    faltan = [p for p in PLAZOS if p not in {x["paso"] for x in tenia}]
    if not faltan:
        log("Viento ECMWF: sin cambios", clave); return
    if tenia:
        log(f"Viento ECMWF: {clave} · completando {len(faltan)} plazos que faltaban")
    # Una corrida nueva se baja aparte y reemplaza a la anterior solo si quedó completa: nunca se mezclan plazos de dos corridas
    nueva = None if tenia else Path(tempfile.mkdtemp())
    with ThreadPoolExecutor(max_workers=3) as ex:
        futuros = {p: ex.submit(plazo, corrida, p, nueva) for p in faltan}
    mallas = [{k: previo[k] for k in ("lat0", "lon0", "dlat", "dlon", "nlat", "nlon")}] if tenia else []
    plazos = list(tenia)
    for p, fut in futuros.items():
        try:
            mallas.append(fut.result())
            plazos.append({"paso": p, "archivo": f"f{p:03d}.bin",
                           "valido": (corrida + timedelta(hours=p)).strftime("%Y-%m-%dT%H:%MZ")})
        except Exception as e:
            log(f"Viento ECMWF: plazo {p} h no disponible:", repr(e))
    plazos.sort(key=lambda x: x["paso"])
    if len(plazos) < len(PLAZOS) // 2 or not mallas or any(m != mallas[0] for m in mallas):
        log("Viento ECMWF: corrida incompleta o grillas distintas; se mantiene lo anterior"); return
    indice = {
        "version": VERSION, "clave": clave, "corrida": corrida.strftime("%Y-%m-%dT%HZ"),
        "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        **mallas[0], "sin_dato": SIN_DATO,
        "campos": [{"clave": c, "escala": e} for c, e in CAMPOS],
        "plazos": plazos,
        "fuente": "ECMWF IFS 0,1° · datos abiertos CC-BY-4.0",
        "extendido": EXTENDIDO,
    }
    if nueva:
        for f in nueva.glob("f*.bin"):
            (CARPETA / f.name).write_bytes(f.read_bytes())
    INDICE.write_text(json.dumps(indice, separators=(",", ":")), encoding="utf-8")
    vigentes = {p["archivo"] for p in plazos}
    for f in CARPETA.glob("f*.bin"):
        if f.name not in vigentes:
            f.unlink()
    log(f"Viento ECMWF: {clave} · {len(plazos)} plazos · {indice['nlat']}×{indice['nlon']} puntos")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        log("Viento ECMWF: error", repr(e))
    try:
        CARPETA.mkdir(parents=True, exist_ok=True)
        (CARPETA / "estado.json").write_text(json.dumps({"hora": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                                                          "registro": REGISTRO[-40:]}, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    sys.exit(0)
