#!/usr/bin/env bash
# Compila SWAN (TU Delft) en macOS Apple Silicon con gfortran y OpenMPI de Homebrew.
#
# Uso:   bash scripts/swan/compilar_swan.sh            (versión por omisión: 41.51)
#        SWAN_VER=4151 SWAN_RAIZ=~/wrf/swan bash scripts/swan/compilar_swan.sh
#
# Requisitos (Homebrew): gcc (gfortran), open-mpi, netcdf, netcdf-fortran. Perl y make vienen con macOS.
# Deja:  $SWAN_RAIZ/bin/swan_mpi.exe   (MPI, para producción)
#        $SWAN_RAIZ/bin/swan_omp.exe   (OpenMP, respaldo)
#        $SWAN_RAIZ/bin/swanrun        (script oficial de ejecución)
#        $SWAN_RAIZ/logs/compilar_*.log
#
# Fuente oficial: https://swanmodel.sourceforge.io/download/download.htm
# El tarball se verifica con su SHA-256 (registrado el 2026-12-17 al descargarlo por primera vez).
set -euo pipefail

SWAN_VER="${SWAN_VER:-4151}"
SWAN_RAIZ="${SWAN_RAIZ:-$HOME/wrf/swan}"
URL="https://swanmodel.sourceforge.io/download/zip/swan${SWAN_VER}.tar.gz"
SHA_4151="325c229f3dde0b812db4ec9ae6fa1cd4086d2109562c389576590ce8f94b26bb"
NETCDFROOT="${NETCDFROOT:-$(brew --prefix)}"   # Homebrew enlaza netcdf y netcdf-fortran en include/ y lib/
NPROC="${NPROC:-$(sysctl -n hw.ncpu)}"

SRC="${SWAN_RAIZ}/src"
LOG="${SWAN_RAIZ}/logs/compilar_$(date +%Y%m%d_%H%M%S).log"
mkdir -p "${SRC}" "${SWAN_RAIZ}/bin" "${SWAN_RAIZ}/logs"
exec > >(tee -a "${LOG}") 2>&1
msg() { echo "[$(date '+%H:%M:%S')] $*"; }
T0=$(date +%s)

for b in gfortran mpifort perl make; do command -v "$b" >/dev/null || { msg "Falta $b"; exit 1; }; done
[ -f "${NETCDFROOT}/include/netcdf.mod" ] || { msg "Falta netcdf-fortran en ${NETCDFROOT}"; exit 1; }
msg "gfortran: $(gfortran -dumpfullversion) · $(mpifort --version | head -1) · NetCDF en ${NETCDFROOT}"

TGZ="${SRC}/swan${SWAN_VER}.tar.gz"
[ -f "${TGZ}" ] || { msg "Descargando ${URL}"; curl -fsSL -m 300 -o "${TGZ}" "${URL}"; }
if [ "${SWAN_VER}" = "4151" ]; then
  echo "${SHA_4151}  ${TGZ}" | shasum -a 256 -c - || { msg "SHA-256 no coincide: no se compila"; exit 1; }
fi

compilar() {   # $1 = mpi | omp
  local modo="$1" dir="${SRC}/build_$1"
  msg "--- Compilando versión ${modo} en ${dir}"
  rm -rf "${dir}"; mkdir -p "${dir}"
  tar xzf "${TGZ}" -C "${dir}" --strip-components 1
  cd "${dir}"
  make config >/dev/null
  # platform.pl deja NETCDFROOT vacío; se activa para que SWAN escriba salidas NetCDF.
  sed -i '' "s|^NETCDFROOT =.*|NETCDFROOT = ${NETCDFROOT}|" macros.inc
  # -O de platform.pl; se sube a -O2 (optimización estándar de gfortran, sin flags agresivos que cambien resultados).
  sed -i '' 's|^FLAGS_OPT = .*|FLAGS_OPT = -O2|' macros.inc
  # Con NETCDFROOT activo, el macros.inc oficial define «X = $(X) ...» (recursivo en GNU make): se pasa a «X += ...».
  perl -pi -e 's/^(\s*)(\w+) = \$\(\2\) /$1$2 += /' macros.inc
  # Sin -j: el Makefile oficial compila los módulos Fortran en orden secuencial.
  make "${modo}" >/dev/null 2> "make_${modo}.err" || { tail -40 "make_${modo}.err"; msg "Error compilando ${modo}"; exit 1; }
  cp swan.exe "${SWAN_RAIZ}/bin/swan_${modo}.exe"
  cp swanrun "${SWAN_RAIZ}/bin/swanrun"; chmod +x "${SWAN_RAIZ}/bin/swanrun"
  msg "OK ${SWAN_RAIZ}/bin/swan_${modo}.exe"
}

compilar mpi
compilar omp
msg "Listo en $(( $(date +%s) - T0 )) s · log ${LOG}"
