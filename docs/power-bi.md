# Power BI

Se ofrece una fuente de lectura, separada de las bases operativas, mediante MongoDB y el servicio de reportes. La información se actualiza cada cinco segundos mientras las dependencias estén disponibles. Power BI la ve cuando actualiza su importación; no es transmisión en tiempo real.

## Power BI Desktop

1. Iniciar USnack y abrir Power BI Desktop en Windows.
2. Obtener datos → Web → `http://localhost:8088/api/reports/bi/sales`.
3. Elegir autenticación **Básica** con usuario `powerbi` y contraseña de `.local/ACCESO_LOCAL.txt`. No incluir la contraseña en código M, URL o repositorio.
4. En una consulta en blanco, abrir Editor avanzado y pegar `powerbi/consultas.m`. Es una función: nombrarla `USnackDatos`.
5. Crear tres consultas: `Ventas = USnackDatos("sales")`, `Compras = USnackDatos("purchases")`, `Gastos = USnackDatos("expenses")`. Aplicar los tipos y medidas indicados en ese archivo y en `powerbi/medidas.dax`.

Si el conector no permite autenticación básica sobre HTTP, usar los CSV exportados en **Reportes** o habilitar HTTPS local con un certificado confiable; no desactivar validaciones del navegador/conector.

Visuales propuestos: tarjetas de ventas confirmadas, compras y gastos; líneas por fecha local; barras por método de pago; tabla de documentos. La diferencia ventas − compras − gastos es flujo simplificado, **no utilidad contable**: no incorpora costo de mercadería consumida, crédito, impuestos ni depreciaciones. Los datasets actuales son cabeceras; el desglose de ventas por producto necesita ampliar la proyección con líneas.

## Informe publicado

Publicar requiere cuenta y permisos/licencia compatibles. Para actualizar desde Power BI Service una fuente que vive en localhost se necesita un gateway de datos de Microsoft configurado en el equipo o una fuente HTTPS accesible de forma controlada. Nunca publicar las bases ni usar “Publicar en la web” para datos privados.

Al disponer de un informe privado, establecer su URL HTTPS de `app.powerbi.com` en `POWERBI_REPORT_URL` dentro de `.env` y ejecutar `docker compose up -d reports`. La pantalla Reportes mostrará un enlace al informe; el acceso seguirá dependiendo de Microsoft. No se incrustan tokens de Power BI en el frontend.

Alternativa inmediata: descargar CSV de ventas, compras y gastos desde el sistema e importarlos en Desktop. Las celdas de texto potencialmente interpretadas como fórmulas se neutralizan en la exportación.
