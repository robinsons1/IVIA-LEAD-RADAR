# Guía de Despliegue en Producción — `crm.ingversia.com` (Servidor i5)

Esta guía te lleva paso a paso para publicar **IVIA Lead Radar** en `https://crm.ingversia.com` dentro de tu servidor **Debian 12 (i5 · `100.92.40.116`)**, con:
- Base de datos **SQLite3 en modo WAL** (`~/crm-server/data/radar.sqlite`) con migración automática de tus 83 prospectos actuales.
- **Login propio** (sin Cloudflare Access) + creación de perfiles (`admin`, `operador` con máx. 20 prospectos por búsqueda, `visor`) + bloqueo para que no corran 2 búsquedas al tiempo y cuidar tus **3.37 GB de RAM libres**.
- **Backups automáticos diarios** en el disco externo **Toshiba (3:00 AM)** y en **Google Drive (9:05 PM + 9:10 PM)**.

---

## Paso 1 — Subir cambios a GitHub (desde tu PC Windows)

```powershell
git status
git add .
git commit -m "feat: SQLite WAL, login multiusuario, roles, bitácora de auditoría y Docker para crm.ingversia.com"
git push origin main
```

---

## Paso 2 — Desplegar el contenedor en el servidor i5

Conéctate por SSH al servidor i5 y ejecuta:

```bash
cd ~
git clone https://github.com/robinsons1/IVIA-LEAD-RADAR.git crm-server
cd ~/crm-server
mkdir -p data/snapshots output
```

### 2.1 Copiar tu base actual (`data/leads.json`) al servidor (opcional, si quieres conservar los 83 leads de tu PC)
Desde **tu PC Windows** (en la carpeta del proyecto), copia `data/leads.json` hacia el i5 por Tailscale:

```powershell
scp data\leads.json robinson@100.92.40.116:~/crm-server/data/leads.json
```

> Al arrancar por primera vez, el servidor detecta `data/leads.json` e importa los 83 prospectos automáticamente a `data/radar.sqlite`.

### 2.2 Crear el archivo `.env` en el i5

Genera un token interno aleatorio para los snapshots:

```bash
openssl rand -hex 24
```

Crea el archivo `.env` en `~/crm-server/.env`:

```bash
nano ~/crm-server/.env
```

Pega esto (cambia `ADMIN_PASSWORD` y `INTERNAL_SNAPSHOT_TOKEN` por los tuyos):

```env
PORT=3000
FORCE_HEADLESS=true
COOKIE_SECURE=true
NODE_NO_WARNINGS=1

ADMIN_USERNAME=robinson
ADMIN_FULL_NAME=Robinson Segura
ADMIN_PASSWORD=PonAquiUnaClaveMuySegura2026!

OPERATOR_MAX_SCRAPE_RESULTS=20
ADMIN_MAX_SCRAPE_RESULTS=100
SESSION_TTL_HOURS=168

INTERNAL_SNAPSHOT_TOKEN=PEGA_AQUI_EL_HEX_DE_OPENSSL
```

Protege los permisos del `.env` y levanta el contenedor:

```bash
chmod 600 ~/crm-server/.env
cd ~/crm-server
docker compose up -d --build
```

Verifica que arrancó bien y migró los datos:

```bash
docker logs -f crm_radar
# En otra terminal (o tras Ctrl+C):
curl -s http://127.0.0.1:8088/api/health
```

Debe responder `{"ok":true,"service":"ivia-crm-radar","leadsCount":83,...}`.

> **Consumo de RAM:** En reposo consume ~80–110 MB de RAM. Cuando alguien lanza una búsqueda Playwright (1 sola a la vez, máx. 20 resultados para operadores), Chromium usa ~350–550 MB y se cierra al terminar (`mem_limit: 1200m`).

---

## Paso 3 — Configurar Cloudflare Tunnel (`crm.ingversia.com`)

1. Entra a **Cloudflare Zero Trust → Networks → Tunnels → `servidor-bogota` → Public Hostname**.
2. Haz clic en **Add a public hostname**:
   - **Subdomain:** `crm`
   - **Domain:** `ingversia.com`
   - **Type:** `HTTP`
   - **URL:** `100.92.40.116:80` *(exclusivo del i5, igual que `nexus` y `n8n`)*
3. **NO agregues aplicación en Cloudflare Access** (el acceso lo controla el login propio de la app).

---

## Paso 4 — Configurar Nginx Proxy Manager (NPM) en el i5

1. Entra al panel de NPM: `http://100.92.40.116:8181`
2. Ve a **Hosts → Proxy Hosts → Add Proxy Host**:
   - **Pestaña Details:**
     - **Domain Names:** `crm.ingversia.com`
     - **Scheme:** `http`
     - **Forward Hostname / IP:** `100.92.40.116`
     - **Forward Port:** `8088`
     - **Cache Assets:** ❌ **DESACTIVADO (OFF)** *(muy importante para no cachear el API)*
     - **Block Common Exploits:** ✅ **ACTIVADO (ON)**
     - **Websockets Support:** ✅ **ACTIVADO (ON)**
   - **Pestaña Advanced** (pega esto en *Custom Nginx Configuration* para que la consola en vivo SSE no se congele ni corte):
     ```nginx
     proxy_buffering off;
     proxy_cache off;
     proxy_read_timeout 3600s;
     proxy_send_timeout 3600s;
     ```
3. Guarda y entra a **`https://crm.ingversia.com`**.
4. Inicia sesión con tu usuario `robinson` y la clave de `.env`. Arriba verás el botón **👥 Usuarios y Actividad** para crear los perfiles de tu equipo.

---

## Paso 5 — Backup Local en Disco Toshiba (3:00 AM — `~/backup_diario.sh`)

Debes agregar **dos cosas** a tu `~/backup_diario.sh`:
1. El bloque `2.6` para respaldar la base SQLite WAL-safe con `VACUUM INTO`.
2. Las exclusiones en `rsync` para no copiar la base SQLite viva en caliente.

### Archivo `~/backup_diario.sh` completo corregido (listo para reemplazar)

Si prefieres no buscar líneas manualmente, aquí tienes tu script completo ya corregido con **CRM Lead Radar** integrado en el bloque `2.6` y las exclusiones de `rsync`:

```bash
#!/bin/bash
# ==============================================================================
# SCRIPT DE COPIAS DE SEGURIDAD INDUSTRIAL + TELEGRAM — IVIA (i5)
# ==============================================================================
if [ -f "/home/robinson/.env_backups" ]; then
    source /home/robinson/.env_backups
else
    echo "Error: No se encontró el archivo de configuración .env_backups"
    exit 1
fi
# ==============================================================================
# 0. VERIFICACIÓN Y AUTO-MONTAJE DEL DISCO TOSHIBA
# ==============================================================================
if ! mountpoint -q /mnt/backup_local; then
    echo "[!] /mnt/backup_local no está montado. Intentando montar automáticamente..." >> /tmp/backup_error.log
    mount /mnt/backup_local 2>/dev/null
    sleep 2
fi
if ! mountpoint -q /mnt/backup_local; then
    TOKEN_CLEAN=$(echo "$TOKEN_TELEGRAM" | tr -d '\r\n ')
    CHAT_CLEAN=$(echo "$CHAT_ID_TELEGRAM" | tr -d '\r\n ')
    MENSAJE_ERROR="🚨 ERROR CRÍTICO — Backup IVIA (i5)
El disco externo Toshiba NO está montado en /mnt/backup_local.
El respaldo fue cancelado automáticamente para proteger el espacio del SSD.
🕐 $(date '+%Y-%m-%d %H:%M:%S')"
    curl -s -X POST "https://api.telegram.org/bot${TOKEN_CLEAN}/sendMessage" \
        -d "chat_id=${CHAT_CLEAN}" \
        --data-urlencode "text=${MENSAJE_ERROR}" > /dev/null
    exit 1
fi
# ==============================================================================
# 0.1 EXTRACCIÓN AUTOMÁTICA DE ESTÁTICOS CONTENERIZADOS (BerdeX 3D)
# ==============================================================================
if docker ps --format '{{.Names}}' | grep -q "^berdex3d_web$"; then
    echo "[INFO] Extrayendo estáticos actualizados de berdex3d_web..."
    mkdir -p /home/robinson/berdex3d-server/dist
    docker cp berdex3d_web:/usr/share/nginx/html/. /home/robinson/berdex3d-server/dist/
    chown -R robinson:robinson /home/robinson/berdex3d-server/dist
fi
# ==============================================================================
# 1. CONFIGURACIÓN DE RUTAS Y TIEMPOS
# ==============================================================================
FECHA=$(date +%Y%m%d_%H%M%S)
HORA_INICIO=$(date +%H:%M:%S)
TIEMPO_INICIO=$(date +%s)
ORIGEN="/home/robinson"
DESTINO_LOCAL="/mnt/backup_local/backups_diarios/$FECHA"
LOG_DIR="/mnt/backup_local/backups_diarios"
LOG_FILE="$LOG_DIR/backup_log.txt"
RETENCION_DIAS=7

ls /mnt/backup_local >/dev/null 2>&1 || true
sleep 3
mkdir -p "$LOG_DIR" 2>/dev/null || true
DIR_OK=0
for i in 1 2 3; do
    if mkdir -p "$DESTINO_LOCAL" 2>/dev/null && touch "$DESTINO_LOCAL/.write_test" 2>/dev/null; then
        rm -f "$DESTINO_LOCAL/.write_test"
        DIR_OK=1
        break
    fi
    sleep 5
done
if [ "$DIR_OK" -ne 1 ]; then
    TOKEN_CLEAN=$(echo "$TOKEN_TELEGRAM" | tr -d '\r\n ')
    CHAT_CLEAN=$(echo "$CHAT_ID_TELEGRAM" | tr -d '\r\n ')
    MENSAJE_ERROR="🚨 ERROR CRÍTICO DE E/S — Backup IVIA (i5)
No se pudo crear ni escribir en $DESTINO_LOCAL tras 3 intentos.
Backup abortado sin borrar copias anteriores. Revisar dmesg y /dev/sdb.
🕐 $(date '+%Y-%m-%d %H:%M:%S')"
    curl -s -X POST "https://api.telegram.org/bot${TOKEN_CLEAN}/sendMessage" \
        -d "chat_id=${CHAT_CLEAN}" \
        --data-urlencode "text=${MENSAJE_ERROR}" > /dev/null
    exit 1
fi
echo "============= INICIO DE BACKUP CRÍTICO: $FECHA =============" >> "$LOG_FILE"

if docker ps --format '{{.Names}}' | grep -q "^lugmia_store$"; then
    echo "[INFO] Extrayendo estáticos actualizados de lugmia_store..." >> "$LOG_FILE"
    mkdir -p "$ORIGEN/lugmia-server/dist"
    docker cp lugmia_store:/app/dist/. "$ORIGEN/lugmia-server/dist/" 2>/dev/null || true
    chown -R robinson:robinson "$ORIGEN/lugmia-server/dist"
fi
# ==============================================================================
# 2. RESPALDO DE BASE DE DATOS: NEXTCLOUD
# ==============================================================================
echo "[+] Iniciando gestión de respaldo Nextcloud..." >> "$LOG_FILE"
if [ ! "$(docker ps -q -f name=nextcloud-server-nextcloud-1)" ] || [ ! "$(docker ps -q -f name=nextcloud-server-nextcloud-db-1)" ]; then
    echo "  [⚠️] Nextcloud o su DB está APAGADO. Intentando encendido de emergencia..." >> "$LOG_FILE"
    cd "$ORIGEN/nextcloud-server" && docker compose up -d
    sleep 20
fi
for intento in {1..3}; do
    echo "  -> Intento $intento de respaldo para Nextcloud..." >> "$LOG_FILE"
    if [ "$(docker ps -q -f name=nextcloud-server-nextcloud-1)" ] && [ "$(docker ps -q -f name=nextcloud-server-nextcloud-db-1)" ]; then
        docker exec --user www-data nextcloud-server-nextcloud-1 php occ maintenance:mode --on >> "$LOG_FILE" 2>&1
        docker exec nextcloud-server-nextcloud-db-1 sh -c 'mariadb-dump --single-transaction --quick -u root -p"${MYSQL_ROOT_PASSWORD:-$MARIADB_ROOT_PASSWORD}" nextcloud' 2>>"$LOG_FILE" | gzip > "$DESTINO_LOCAL/nextcloud_$FECHA.sql.gz"
        PIPE_RCS=("${PIPESTATUS[@]}")
        DUMP_RC=${PIPE_RCS[0]:-1}
        GZIP_RC=${PIPE_RCS[1]:-1}
        docker exec --user www-data nextcloud-server-nextcloud-1 php occ maintenance:mode --off >> "$LOG_FILE" 2>&1
        if [ "$DUMP_RC" -eq 0 ] && [ "$GZIP_RC" -eq 0 ] && gzip -t "$DESTINO_LOCAL/nextcloud_$FECHA.sql.gz" 2>/dev/null && [ "$(stat -c%s "$DESTINO_LOCAL/nextcloud_$FECHA.sql.gz")" -gt 100 ]; then
            echo "  [✅] Base de datos Nextcloud respaldada con éxito ($(du -h "$DESTINO_LOCAL/nextcloud_$FECHA.sql.gz" | awk '{print $1}'))." >> "$LOG_FILE"
            break
        else
            echo "  [❌] Falló el volcado de Nextcloud (dump=$DUMP_RC, gzip=$GZIP_RC). Reintentando..." >> "$LOG_FILE"
            rm -f "$DESTINO_LOCAL/nextcloud_$FECHA.sql.gz"
        fi
    else
        echo "  [❌] Los contenedores de Nextcloud no respondieron en el intento $intento." >> "$LOG_FILE"
    fi
    sleep 30
done
# ==============================================================================
# 2.2 RESPALDO DE BASE DE DATOS: NEXUS
# ==============================================================================
echo "[+] Iniciando gestión de respaldo Nexus..." >> "$LOG_FILE"
if [ ! "$(docker ps -q -f name=nexus_postgres)" ]; then
    echo "  [⚠️] nexus_postgres está APAGADO. Intentando encendido de emergencia..." >> "$LOG_FILE"
    cd "$ORIGEN/nexus-server" && docker compose up -d
    sleep 15
fi
if [ "$(docker ps -q -f name=nexus_postgres)" ]; then
    docker exec nexus_postgres pg_dumpall -U nexus | gzip > "$DESTINO_LOCAL/nexus_postgres_$FECHA.sql.gz"
    if [ -s "$DESTINO_LOCAL/nexus_postgres_$FECHA.sql.gz" ]; then
        echo "  [✅] Base de datos Nexus respaldada con éxito." >> "$LOG_FILE"
    else
        echo "  [❌] ERROR CRÍTICO: El volcado de Nexus falló o está vacío." >> "$LOG_FILE"
    fi
else
    echo "  [❌] ERROR CRÍTICO: No se pudo levantar el contenedor de Nexus para el backup." >> "$LOG_FILE"
fi
# ==============================================================================
# 2.3 RESPALDO DE BASE DE DATOS: PATRIMONIO & FINANZAS (SQLite3 WAL-Safe)
# ==============================================================================
echo "[+] Iniciando gestión de respaldo Patrimonio (SQLite3)..." >> "$LOG_FILE"
if [ ! "$(docker ps -q -f name=^patrimonio_app$)" ]; then
    echo "  [⚠️] patrimonio_app está APAGADO. Intentando encendido de emergencia..." >> "$LOG_FILE"
    cd "$ORIGEN/patrimonio-server" && docker compose up -d
    sleep 10
fi
if [ "$(docker ps -q -f name=^patrimonio_app$)" ]; then
    docker exec patrimonio_app node -e "
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync('/app/data/patrimonio_boveda.sqlite');
      db.exec(\"VACUUM INTO '/tmp/patrimonio_clean.sqlite'\");
      db.close();
    " >> "$LOG_FILE" 2>&1
    docker cp patrimonio_app:/tmp/patrimonio_clean.sqlite "$DESTINO_LOCAL/patrimonio_$FECHA.sqlite" >> "$LOG_FILE" 2>&1
    docker exec patrimonio_app rm -f /tmp/patrimonio_clean.sqlite
    if [ -s "$DESTINO_LOCAL/patrimonio_$FECHA.sqlite" ]; then
        gzip -f "$DESTINO_LOCAL/patrimonio_$FECHA.sqlite"
        echo "  [✅] Base de datos Patrimonio respaldada con éxito (WAL-safe)." >> "$LOG_FILE"
    else
        echo "  [❌] ERROR CRÍTICO: El volcado SQLite de Patrimonio falló o está vacío." >> "$LOG_FILE"
    fi
else
    echo "  [❌] ERROR CRÍTICO: No se pudo levantar patrimonio_app para el backup." >> "$LOG_FILE"
fi
# ==============================================================================
# 2.4 RESPALDO DE BASE DE DATOS: VAULTWARDEN (SQLite3 WAL-Safe)
# ==============================================================================
echo "[+] Iniciando gestión de respaldo Vaultwarden (SQLite3)..." >> "$LOG_FILE"
if [ -f "$ORIGEN/vaultwarden-server/vw-data/db.sqlite3" ]; then
    python3 -c "
import sqlite3, sys
src = sqlite3.connect('$ORIGEN/vaultwarden-server/vw-data/db.sqlite3', timeout=30)
dst = sqlite3.connect('$DESTINO_LOCAL/vaultwarden_$FECHA.sqlite3')
src.backup(dst)
chk = dst.execute('PRAGMA integrity_check;').fetchone()[0]
dst.close()
src.close()
if chk != 'ok':
    sys.exit(f'Integrity check failed: {chk}')
" >> "$LOG_FILE" 2>&1
    if [ $? -eq 0 ] && [ -s "$DESTINO_LOCAL/vaultwarden_$FECHA.sqlite3" ]; then
        gzip -f "$DESTINO_LOCAL/vaultwarden_$FECHA.sqlite3"
        echo "  [✅] Base de datos Vaultwarden respaldada con éxito (WAL-safe, $(du -h "$DESTINO_LOCAL/vaultwarden_$FECHA.sqlite3.gz" | awk '{print $1}'))." >> "$LOG_FILE"
    else
        echo "  [❌] Error: Falló el respaldo atómico de Vaultwarden." >> "$LOG_FILE"
        rm -f "$DESTINO_LOCAL/vaultwarden_$FECHA.sqlite3"
    fi
else
    echo "  [⚠️] No se encontró $ORIGEN/vaultwarden-server/vw-data/db.sqlite3" >> "$LOG_FILE"
fi
# ==============================================================================
# 2.5 RESPALDO DE BASE DE DATOS: LUGMIA STORE (SQLite3 WAL-Safe)
# ==============================================================================
echo "[+] Iniciando gestión de respaldo Lugmia Store (SQLite3)..." >> "$LOG_FILE"
if [ "$(docker ps -q -f name=^lugmia_store$)" ]; then
    docker exec lugmia_store node -e "
      const Database = require('better-sqlite3');
      const fs = require('fs');
      try { fs.unlinkSync('/tmp/lugmia_clean.sqlite'); } catch {}
      const db = new Database('/app/data/lugmia.sqlite', { timeout: 15000 });
      db.exec(\"VACUUM INTO '/tmp/lugmia_clean.sqlite'\");
      db.close();
    " >> "$LOG_FILE" 2>&1
    docker cp lugmia_store:/tmp/lugmia_clean.sqlite "$DESTINO_LOCAL/lugmia_$FECHA.sqlite" >> "$LOG_FILE" 2>&1
    docker exec lugmia_store rm -f /tmp/lugmia_clean.sqlite
    if [ -s "$DESTINO_LOCAL/lugmia_$FECHA.sqlite" ]; then
        gzip -f "$DESTINO_LOCAL/lugmia_$FECHA.sqlite"
        echo "  [✅] Base de datos Lugmia respaldada con éxito (WAL-safe)." >> "$LOG_FILE"
    else
        echo "  [❌] ERROR CRÍTICO: El volcado de Lugmia falló o está vacío." >> "$LOG_FILE"
    fi
else
    echo "  [⚠️] lugmia_store está apagado; omitiendo volcado activo." >> "$LOG_FILE"
fi
# ==============================================================================
# 2.6 RESPALDO DE BASE DE DATOS: CRM LEAD RADAR (SQLite3 WAL-Safe)
# ==============================================================================
echo "[+] Iniciando gestión de respaldo CRM Lead Radar (SQLite3)..." >> "$LOG_FILE"
if [ ! "$(docker ps -q -f name=^crm_radar$)" ]; then
    echo "  [⚠️] crm_radar está APAGADO. Intentando encendido de emergencia..." >> "$LOG_FILE"
    cd "$ORIGEN/crm-server" && docker compose up -d
    sleep 10
fi
if [ "$(docker ps -q -f name=^crm_radar$)" ]; then
    docker exec crm_radar node -e "
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync('/app/data/radar.sqlite');
      db.exec(\"VACUUM INTO '/tmp/crm_radar_clean.sqlite'\");
      db.close();
    " >> "$LOG_FILE" 2>&1
    docker cp crm_radar:/tmp/crm_radar_clean.sqlite "$DESTINO_LOCAL/crm_radar_$FECHA.sqlite" >> "$LOG_FILE" 2>&1
    docker exec crm_radar rm -f /tmp/crm_radar_clean.sqlite
    if [ -s "$DESTINO_LOCAL/crm_radar_$FECHA.sqlite" ]; then
        gzip -f "$DESTINO_LOCAL/crm_radar_$FECHA.sqlite"
        echo "  [✅] Base de datos CRM Radar respaldada con éxito (WAL-safe, $(du -h "$DESTINO_LOCAL/crm_radar_$FECHA.sqlite.gz" | awk '{print $1}'))." >> "$LOG_FILE"
    else
        echo "  [❌] ERROR CRÍTICO: El volcado SQLite de CRM Radar falló o está vacío." >> "$LOG_FILE"
        rm -f "$DESTINO_LOCAL/crm_radar_$FECHA.sqlite"
    fi
else
    echo "  [❌] ERROR CRÍTICO: No se pudo levantar crm_radar para el backup." >> "$LOG_FILE"
fi
# ==============================================================================
# 3. RESPALDO GENERAL MASIVO CON EXCLUSIONES (RSYNC)
# ==============================================================================
echo "[+] Ejecutando copia masiva incremental de archivos y volúmenes..." >> "$LOG_FILE"
rsync -av --delete \
  --exclude='ipfs/' \
  --exclude='Descargas/' \
  --exclude='Público/' \
  --exclude='Música/' \
  --exclude='Videos/' \
  --exclude='Documentos/' \
  --exclude='Escritorio/' \
  --exclude='Imágenes/' \
  --exclude='Plantillas/' \
  --exclude='venv/' \
  --exclude='.cache/' \
  --exclude='.vscode-server/' \
  --exclude='.mozilla/' \
  --exclude='.dotnet/' \
  --exclude='.copilot/' \
  --exclude='.gemini/' \
  --exclude='.antigravity*/' \
  --exclude='*icon_cache*' \
  --exclude='*listsCache*' \
  --exclude='*cache*' \
  --exclude='jellyfin-server/cache/' \
  --exclude='jellyfin-server/config/data/metadata/' \
  --exclude='.xsession-errors*' \
  --exclude='.Xauthority' \
  --exclude='lugmia-server/data/lugmia.sqlite' \
  --exclude='lugmia-server/data/lugmia.sqlite-wal' \
  --exclude='lugmia-server/data/lugmia.sqlite-shm' \
  --exclude='.ICEauthority' \
  --exclude='.dmrc' \
  --exclude='nextcloud-server/data/apps/' \
  --exclude='nextcloud-server/data/custom_apps/' \
  --exclude='nextcloud-server/data/core/' \
  --exclude='nextcloud-server/data/3rdparty/' \
  --exclude='nextcloud-server/data/lib/' \
  --exclude='nextcloud-server/data/dist/' \
  --exclude='nextcloud-server/data/data/appdata_*/preview/' \
  --exclude='pihole-server/etc-pihole/pihole-FTL.db*' \
  --exclude='pihole-server/etc-pihole/gravity_old.db' \
  --exclude='patrimonio-server/data/patrimonio_boveda.sqlite*' \
  --exclude='patrimonio-server/data/patrimonio_clean.sqlite' \
  --exclude='crm-server/data/radar.sqlite*' \
  --exclude='crm-server/data/snapshots/' \
  --exclude='vaultwarden-server/vw-data/db.sqlite3*' \
  --exclude='vaultwarden-server/vw-data/db_clean.sqlite3' \
  "$ORIGEN/" "$DESTINO_LOCAL/archivos_servidor/"
echo "[+] Sincronización general de estructuras completada." >> "$LOG_FILE"
setfacl -R -m u:backup_pull:rX "$DESTINO_LOCAL/archivos_servidor/"
setfacl -R -d -m u:backup_pull:rX "$DESTINO_LOCAL/archivos_servidor/"
echo "[+] ACLs de backup_pull re-aplicadas sobre $DESTINO_LOCAL/archivos_servidor/." >> "$LOG_FILE"
# ==============================================================================
# 4. POLÍTICA DE RETENCIÓN ESTRICTA (7 DÍAS)
# ==============================================================================
echo "[+] Aplicando limpieza de ciclos antiguos (Retención: $RETENCION_DIAS días)..." >> "$LOG_FILE"
ls -1d /mnt/backup_local/backups_diarios/[0-9]*/ 2>/dev/null | sort | head -n -$RETENCION_DIAS | xargs rm -rf
echo "============= FIN DE BACKUP: $(date +%Y%m%d_%H%M%S) =============" >> "$LOG_FILE"
echo "" >> "$LOG_FILE"
# ==============================================================================
# 5. ENVÍO DE NOTIFICACIÓN A TELEGRAM CON ESTADO DE DISCO Y COPIA
# ==============================================================================
TOKEN_CLEAN=$(echo "$TOKEN_TELEGRAM" | tr -d '\r\n ')
CHAT_CLEAN=$(echo "$CHAT_ID_TELEGRAM" | tr -d '\r\n ')
HORA_FIN=$(date +%H:%M:%S)
TIEMPO_FIN=$(date +%s)
DURACION=$(( (TIEMPO_FIN - TIEMPO_INICIO) / 60 ))
SEGUNDOS_EXTRA=$(( (TIEMPO_FIN - TIEMPO_INICIO) % 60 ))
PESO_COPIA=$(du -sh "$DESTINO_LOCAL" 2>/dev/null | awk '{print $1}')
DISCO_INFO=$(df -h /mnt/backup_local | awk 'NR==2 {print "Total: "$2" | Usado: "$3" ("$5") | Libre: "$4}')
RESUMEN=$(tail -n 12 "$LOG_FILE")
MENSAJE="🤖 REPORTE DE BACKUP AUTOMÁTICO — IVIA (i5) 🤖
🕐 Inicio:    $HORA_INICIO
🕑 Fin:       $HORA_FIN
⏱️ Duración:  ${DURACION}m ${SEGUNDOS_EXTRA}s
💾 Toshiba:   $DISCO_INFO
📦 Peso hoy:  $PESO_COPIA
$RESUMEN"
curl -s -X POST "https://api.telegram.org/bot${TOKEN_CLEAN}/sendMessage" \
     -d "chat_id=${CHAT_CLEAN}" \
     --data-urlencode "text=${MENSAJE}" > /dev/null
```

---

## Paso 6 — Backup Nocturno a Google Drive (9:05 PM + 9:10 PM en `rclone_sync`)

### 6.1 Agregar el snapshot automático de las 9:05 PM al `crontab` de `robinson`
Abre el crontab del usuario `robinson`:

```bash
crontab -e
```

Agrega esta línea junto a tus otros cron de las 9:05 PM (reemplaza `PEGA_AQUI_EL_HEX_DE_OPENSSL` por el `INTERNAL_SNAPSHOT_TOKEN` de `~/crm-server/.env`):

```cron
5 21 * * * curl -sf -X POST -H "X-Snapshot-Token: PEGA_AQUI_EL_HEX_DE_OPENSSL" http://127.0.0.1:8088/api/internal/snapshot > /dev/null
```

### 6.2 Archivo `~/rclone-server/docker-compose.yml` completo corregido
Se agrega únicamente el volumen `- ~/crm-server/data/snapshots:/backups/crm_radar:ro`:

```yaml
services:
  rclone-sync:
    image: rclone/rclone:latest
    container_name: rclone_sync
    restart: unless-stopped
    entrypoint: /bin/sh
    command: -c "chown root:root /etc/crontabs/root && chmod 600 /etc/crontabs/root && crond -f"
    environment:
      TZ: America/Bogota
    volumes:
      - ~/.config/rclone:/config/rclone
      - /home/robinson/.env_backups:/config/.env_backups:ro
      - ~/nexus-backup/backups:/backups/nexus:ro
      - ~/vaultwarden-server/vw-data:/backups/vaultwarden:ro
      - ~/patrimonio-server/data:/backups/presupuesto:ro
      - ~/lugmia-server/data/snapshots:/backups/lugmia_snapshots:ro
      - ~/lugmia-server/data/media:/backups/lugmia_media:ro
      - ~/crm-server/data/snapshots:/backups/crm_radar:ro
      - ./sync.sh:/sync.sh:ro
      - ./crontab:/etc/crontabs/root
    logging:
      driver: "json-file"
      options:
        max-size: "50m"
        max-file: "3"
```

### 6.3 Archivo `~/rclone-server/sync.sh` completo corregido
Sube los snapshots de CRM Lead Radar hacia `gdrive:NEXUS-Backups/crm_radar`, aplica retención de 30 días y los reporta en Telegram:

```sh
#!/bin/sh
DATE=$(date +%Y%m%d_%H%M%S)
CONF="/config/rclone/rclone.conf"
REMOTE="gdrive:NEXUS-Backups"
if [ -f "/config/.env_backups" ]; then
  . /config/.env_backups
fi
TOKEN_CLEAN=$(echo "$TOKEN_TELEGRAM" | tr -d '\r\n ')
CHAT_CLEAN=$(echo "$CHAT_ID_TELEGRAM" | tr -d '\r\n ')

# 1. Empaquetar Vaultwarden (excluyendo SQLite en caliente; incluye db_clean.sqlite3 y rsa_key.pem)
TAR_VW="/tmp/vaultwarden_${DATE}.tar.gz"
if [ -d "/backups/vaultwarden" ]; then
  tar -czf "$TAR_VW" --exclude='db.sqlite3' --exclude='db.sqlite3-wal' --exclude='db.sqlite3-shm' -C /backups/vaultwarden . 2>/dev/null
fi

# 2. Subir Nexus (PostgreSQL dumps)
rclone --config "$CONF" copy /backups/nexus "$REMOTE/nexus" --stats 5s --stats-one-line -v
EXIT_NEXUS=$?

# 3. Subir Vaultwarden (Snapshot .tar.gz)
if [ -f "$TAR_VW" ]; then
  rclone --config "$CONF" copy "$TAR_VW" "$REMOTE/vaultwarden" --stats 5s --stats-one-line -v
  EXIT_VW=$?
  rm -f "$TAR_VW"
else
  EXIT_VW=1
fi

# 4. Subir Patrimonio (SQLite limpio WAL-safe, JSON, SQL y snapshots)
if [ -d "/backups/presupuesto" ]; then
  rclone --config "$CONF" copy /backups/presupuesto "$REMOTE/presupuesto" \
    --exclude "patrimonio_boveda.sqlite" \
    --exclude "patrimonio_boveda.sqlite-wal" \
    --exclude "patrimonio_boveda.sqlite-shm" \
    --stats 5s --stats-one-line -v
  EXIT_PATRI=$?
else
  EXIT_PATRI=1
fi

# 4.5 Subir Lugmia (Snapshot WAL-safe y multimedia WebP)
if [ -d "/backups/lugmia_snapshots" ]; then
  rclone --config "$CONF" copy /backups/lugmia_snapshots "$REMOTE/lugmia/snapshots" --stats 5s --stats-one-line -v
  EXIT_LUGMIA_DB=$?
  rclone --config "$CONF" copy /backups/lugmia_media "$REMOTE/lugmia/media" --stats 5s --stats-one-line -v
  EXIT_LUGMIA_MEDIA=$?
else
  EXIT_LUGMIA_DB=1
  EXIT_LUGMIA_MEDIA=1
fi

# 4.6 Subir CRM Lead Radar (Snapshots SQLite3 WAL-safe)
if [ -d "/backups/crm_radar" ]; then
  rclone --config "$CONF" copy /backups/crm_radar "$REMOTE/crm_radar" --stats 5s --stats-one-line -v
  EXIT_CRM=$?
else
  EXIT_CRM=1
fi

# 5. Política de retención (30 días)
rclone --config "$CONF" delete "$REMOTE/nexus" --min-age 30d 2>/dev/null || true
rclone --config "$CONF" delete "$REMOTE/vaultwarden" --min-age 30d 2>/dev/null || true
rclone --config "$CONF" delete "$REMOTE/presupuesto/snapshots" --min-age 30d 2>/dev/null || true
rclone --config "$CONF" delete "$REMOTE/crm_radar" --min-age 30d 2>/dev/null || true

# 6. Conteo y verificación en Drive
FILES_NEXUS=$(rclone --config "$CONF" ls "$REMOTE/nexus" 2>/dev/null | wc -l)
FILES_VW=$(rclone --config "$CONF" ls "$REMOTE/vaultwarden" 2>/dev/null | wc -l)
FILES_PATRI=$(rclone --config "$CONF" ls "$REMOTE/presupuesto" 2>/dev/null | wc -l)
FILES_LUGMIA=$(rclone --config "$CONF" ls "$REMOTE/lugmia" 2>/dev/null | wc -l)
FILES_CRM=$(rclone --config "$CONF" ls "$REMOTE/crm_radar" 2>/dev/null | wc -l)
TOTAL_FILES=$((FILES_NEXUS + FILES_VW + FILES_PATRI + FILES_LUGMIA + FILES_CRM))

# 7. Notificación a Telegram
if [ $EXIT_NEXUS -eq 0 ] && [ $EXIT_VW -eq 0 ] && [ $EXIT_PATRI -eq 0 ] && [ $EXIT_LUGMIA_DB -eq 0 ] && [ $EXIT_LUGMIA_MEDIA -eq 0 ] && [ $EXIT_CRM -eq 0 ]; then
  STATUS="☁️ Sync Google Drive completado"
  DETALLE="🐘 Nexus: OK (${FILES_NEXUS} backups)%0A🔐 Vaultwarden: OK (${FILES_VW} snapshots)%0A💰 Patrimonio: OK (${FILES_PATRI} archivos)%0A🌸 Lugmia: OK (${FILES_LUGMIA} archivos)%0A🎯 CRM Radar: OK (${FILES_CRM} snapshots)"
else
  STATUS="⚠️ Alerta en Sync Google Drive"
  DETALLE="🐘 Nexus: ${EXIT_NEXUS}%0A🔐 Vaultwarden: ${EXIT_VW}%0A💰 Patrimonio: ${EXIT_PATRI}%0A🌸 Lugmia: DB=${EXIT_LUGMIA_DB} MEDIA=${EXIT_LUGMIA_MEDIA}%0A🎯 CRM Radar: ${EXIT_CRM}"
fi
wget -qO- "https://api.telegram.org/bot${TOKEN_CLEAN}/sendMessage" \
  --post-data="chat_id=${CHAT_CLEAN}&text=${STATUS}%0A📅 Fecha: ${DATE}%0A${DETALLE}%0A📁 Total en Drive: ${TOTAL_FILES} archivos" > /dev/null 2>&1
```

Aplica el cambio de `rclone_sync`:

```bash
cd ~/rclone-server
docker compose up -d
```

---

## Paso 7 — Probar que los backups funcionan hoy mismo

```bash
# 1. Probar snapshot manual + subida a Google Drive
curl -sf -X POST -H "X-Snapshot-Token: PEGA_AQUI_EL_HEX_DE_OPENSSL" http://127.0.0.1:8088/api/internal/snapshot
docker exec rclone_sync /bin/sh /sync.sh
docker exec rclone_sync rclone ls gdrive:NEXUS-Backups/crm_radar

# 2. Probar backup local al Toshiba (como root)
sudo /home/robinson/backup_diario.sh
```

### Procedimiento de restauración si algún día lo necesitas
1. Detener el contenedor: `cd ~/crm-server && docker compose down`
2. Borrar los 3 archivos activos de SQLite: `rm -f ~/crm-server/data/radar.sqlite ~/crm-server/data/radar.sqlite-wal ~/crm-server/data/radar.sqlite-shm`
3. Copiar el snapshot desde Google Drive (o descomprimir `crm_radar_*.sqlite.gz` del Toshiba) y renombrarlo a `~/crm-server/data/radar.sqlite`.
4. Encender de nuevo: `cd ~/crm-server && docker compose up -d`

### Monitoreo opcional
- En **Uptime Kuma** (`http://100.92.40.116:3001`), agrega un monitor HTTP(s) apuntando a `https://crm.ingversia.com/api/health`.
