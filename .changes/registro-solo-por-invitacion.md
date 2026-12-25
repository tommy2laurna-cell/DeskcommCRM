---
impacto: nada_mudou
secao: corrigido
titulo: El instalador deja el registro solo por invitación
---
Sin `SIGNUP_MODE`, cualquiera podía crear una cuenta en el servidor. El instalador ahora escribe `so_convite` si no está definido y conserva el que haya. Si volvés a correr el instalador en una instalación que no lo tenía, queda solo por invitación; para dejarlo abierto, usá `aberto` o cambialo en /admin/cadastro.
