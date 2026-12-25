---
impacto: nada_mudou
secao: corrigido
titulo: La copia diaria ahora guarda los archivos (adjuntos, documentos y logos)
---
`operacion/backup.sh` copia todos los buckets de Supabase Storage, cifrados y solo lo nuevo. Si un archivo falla, avisa por mail y sale con error; la base ya quedó subida. Para restaurarlos en un proyecto nuevo, pasale a `operacion/restaurar.sh` las variables `RESTORE_SUPABASE_URL` y `RESTORE_SERVICE_KEY`. Las copias viejas se siguen restaurando, sin archivos.
