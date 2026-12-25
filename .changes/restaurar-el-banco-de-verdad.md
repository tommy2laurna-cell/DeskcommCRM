---
impacto: nada_mudou
secao: corrigido
titulo: restore.sh restaura de verdad o avisa que no tocó nada
---
Sobre una base con datos, `restore.sh` no restauraba y decía «✓ banco restaurado». Ahora vuelve los datos y los usuarios a como estaban en la copia, en una sola transacción: si algo falla, la base queda como estaba y lo dice. No toca el esquema: la base tiene que ser de una instalación ya hecha.
