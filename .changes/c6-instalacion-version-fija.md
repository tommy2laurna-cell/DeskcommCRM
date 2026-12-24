---
impacto: capacidade_nova
secao: alterado
titulo: Sin versión fija no se instala, y un control previo dice qué le falta al servidor
---

Si al `.env` le falta `APP_IMAGE`, `WORKER_IMAGE` o `SCHEDULER_IMAGE`, Docker
ahora se detiene y dice cuál falta, en vez de bajar la última versión publicada.
Las instalaciones hechas con el instalador ya tienen las tres. Antes de instalar
se puede correr `bash hostgator-setup-kit/control-previo.sh tu.dominio.com`, que
revisa memoria, disco, puertos, procesador, dominio y acceso a la base. Las
preguntas del instalador salen en español y las pantallas ya no muestran ningún
pedazo de las claves.
