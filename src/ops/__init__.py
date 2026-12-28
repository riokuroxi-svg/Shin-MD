"""Dominio de OPERACIONES de Kanshi: el cerebro que gestiona a Shin por dentro.

No habla con usuarios. Decide y ejecuta tareas internas del núcleo con el MISMO
contrato de decisión estilo Laya que el dominio de mensajes:

    prob · prediction_set · abstain · route (auto/review) · route_reason

pero con políticas exactas y auditables en vez de red neuronal: para archivos,
cuotas y sesiones una red sería menos fiable y menos auditable. Los candados de
seguridad son DUROS (código, no configuración): las sesiones de WhatsApp de los
sub-bots jamás se borran, y el ejecutor solo opera dentro de las carpetas del bot.
"""
