# IVIA Lead Radar — CRM Multiusuario y Motor de Prospección

Plataforma comercial de prospección, auditoría técnica digital y seguimiento CRM diseñada para **IVIA (`https://ivia.ingversia.com`)**.

## 🛠️ Capacidades Principales
- **Playwright + Google Chrome / Chromium**: Extracción automatizada desde Google Maps sin pagar Google Places API (con límite configurable por rol).
- **Auditoría Web y DNS (`cheerio` + `node:dns`)**: Verificación HTTP/HTTPS, certificado SSL, velocidad de carga, vista móvil, widget WhatsApp, correos `@gmail`/`@hotmail` vs corporativos y registros MX.
- **SQLite3 WAL + Multiusuario (`data/radar.sqlite`)**: Base de datos transaccional con roles (`admin`, `operador`, `visor`), sesiones seguras, último ingreso (`last_seen_at`), control de concurrencia de scraping, calendario hábil de Colombia (festivos CO) y bitácora completa de actividad de usuarios y prospectos.
- **Mensajes Personalizados y Guía IVIA**: Plantillas automáticas según perfil de Google Maps y hallazgo técnico, gestor privado/compartido de *Mis mensajes* y guía comercial lista para copiar al chat.
- **ExcelJS + CSV**: Exportación ejecutiva a `.xlsx` con colores por prioridad, filtros automáticos y enlaces directos de WhatsApp.

---

## 💼 Portafolio y Tarifas Oficiales IVIA (Referencia Comercial)

### 1. Páginas Web, Tiendas Online y Sistemas a la Medida
| Plan / Solución | Mensualidad | Modalidad Anual | Qué incluye |
| --- | --- | --- | --- |
| **Plan Básico** | `$89.000 COP/mes` *(Setup: `$180.000`)* | `$890.000 COP/año` *(2 meses gratis + Setup `$0`)* | Dominio estándar 1 año, sitio One-Page móvil, 1 correo corporativo, NVMe + SSL, botón WhatsApp y Maps. |
| **Plan Pro Empresa** ⭐ | `$149.000 COP/mes` *(Setup: `$290.000`)* | `$1.490.000 COP/año` *(2 meses gratis + Setup `$0`)* | Dominio estándar, sitio multi-página, cotizador inteligente, 3 correos corporativos, 2 cambios/mes + backups y SSL. |
| **Tienda Online** | `$189.000 COP/mes` *(Setup promo: `$590.000`)* | `$1.890.000 COP/año` *(2 meses gratis + Setup `$0`)* | Nequi/PSE/Tarjetas con 0% comisión, panel privado, rótulos de despacho, recuperación por WhatsApp y portal de rastreo. |
| **Desarrollo & Sistemas a la Medida** | Según alcance | Cotización a medida | Citas, inventario, CRM propio, portales VIP, generación automática de PDFs e integraciones sin licencias por usuario. |

### 2. Planes de Correo Corporativo (`https://ivia.ingversia.com/correo-corporativo/`)
| Plan | Mensual (sin permanencia) | Anual (Activación `$0`) | Alcance principal |
| --- | --- | --- | --- |
| **Plan Profesional** *(1–2 personas)* | `$39.000 COP/mes` + `$160.000` activación y dominio *(pago único)* | `$45.000 COP/mes` (`$540.000/año` · ahorras `$88.000`) | Hasta 2 cuentas de 5 GB, dominio estándar incluido*, Outlook/Gmail/celular, SPF/DKIM/DMARC y soporte WhatsApp. |
| **Plan Empresa** ⭐ *(Equipos)* | `$69.000 COP/mes` + `$290.000` activación y dominio *(pago único)* | `$79.000 COP/mes` (`$948.000/año` · ahorras `$170.000`) | Hasta 5 cuentas de 5 GB, dominio estándar incluido*, Outlook/Gmail/móvil, calendario y contactos compartidos, reasignación/alias y soporte prioritario WhatsApp. |
| **Plan Corporativo** *(+5 personas · Marca blanca)* | — | Desde `$220.000 COP/mes` *(facturación anual a medida)* | 5+ cuentas escalables de 50 GB c/u, marca blanca, copia de seguridad/archivo/eDiscovery, dominio incluido*, Outlook/Gmail/móvil/S/MIME y soporte dedicado. |
| **Configuración Arranque** *(Ya tiene dominio)* | **`$180.000 COP` pago único** | Sin mensualidades | Conexión de dominio actual en Zoho Mail (hasta 2 cuentas de 5 GB) + SPF/DKIM/DMARC + entrega de accesos admin. Acceso exclusivo vía Web y App móvil Zoho (no incluye Outlook/Gmail ni administración mensual). |

> \*Extensiones de dominio estándar seleccionadas incluidas en planes administrados (extensiones especiales se cotizan aparte). Tarifas finales en COP — Prestador No Responsable de IVA (RUT Cód. 49). Migración IMAP de correos anteriores se cotiza aparte según volumen.

---

## 🚀 Cómo Usar la Herramienta

### Opción 1: Dashboard Web Ejecutivo (Local o Producción)
Inicia el servidor local:
```powershell
npm start
```
Abre en tu navegador: **[http://localhost:3000](http://localhost:3000)**

Para despliegue en servidor Debian 12 + Docker + Nginx Proxy Manager + Cloudflare Tunnel + backups WAL-safe (Toshiba + Google Drive), consulta [DEPLOY_SERVIDOR.md](./DEPLOY_SERVIDOR.md).

### Opción 2: Pruebas Automatizadas
```powershell
npm test
```

### Opción 3: Modo Consola (CLI)
```powershell
# Buscar 20 negocios de un rubro y exportar automáticamente a Excel y CSV
node src/cli.js --query "Firmas de Abogados" --location "Bogotá" --limit 20 --export

# Reanudar una búsqueda interrumpida desde el último checkpoint
node src/cli.js --query "Firmas de Abogados" --location "Bogotá" --limit 50 --resume --export

# Ver el navegador Chrome en vivo mientras busca
node src/cli.js --query "Consultorios Médicos" --location "Medellín" --limit 15 --headed --export

# Solo exportar la base de datos actual a Excel y CSV
npm run export
```

Los reportes exportados se guardan en `output/` y la base de datos activa se almacena en `data/radar.sqlite`.
