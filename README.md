# Rifamatic
Webapp gratuita para organizadores de rifas virtuales con recorte de fondo por IA en navegador, control de pagos, motor gráfico HTML5 Canvas y recordatorios automáticos.

## Variables de entorno en Vercel
- `SUPABASE_URL`: URL del proyecto en Supabase
- `SUPABASE_SERVICE_ROLE_KEY`: Clave privada service_role para el Cron Job
- `BREVO_API_KEY`: API Key transaccional de Brevo
- `BREVO_SENDER_EMAIL`: Correo remitente verificado en Brevo
- `CRON_SECRET`: Token secreto para proteger `/api/cron-reminders`
- `GEMINI_API_KEY` *(opcional)*: API Key de Google AI Studio para `/api/generate-copy`
