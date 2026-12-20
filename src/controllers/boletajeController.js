import * as boletajeService from '../services/boletajeService.js';

export async function cotizar(req, res) {
    const { data, engine } = await boletajeService.cotizarCompra(req.body);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function listarMisReservaciones(req, res) {
    const { data, engine } = await boletajeService.listarMisReservaciones(req.user.id);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function comprarAsiento(req, res) {
    const { data, engine } = await boletajeService.comprarAsiento({
        idUsuario: req.user.id,
        idAsiento: req.body.idAsiento,
        idMetodo: req.body.idMetodo
    });
    res.set('X-DB-Engine', engine);
    res.status(201).json({
        ok: true,
        message: data.mensaje,
        data: { ...data, motor: engine }
    });
}

export async function comprarAsientosLote(req, res) {
    const { data, engine } = await boletajeService.comprarAsientosLote({
        idUsuario: req.user.id,
        idsAsientos: req.body.idsAsientos,
        idMetodo: req.body.idMetodo
    });
    res.set('X-DB-Engine', engine);
    res.status(201).json({
        ok: true,
        message: data.mensaje,
        data: { ...data, motor: engine }
    });
}

export async function cancelarReservacion(req, res) {
    const { folio } = req.validated.params;
    const { data, engine } = await boletajeService.cancelarReservacion({
        folio,
        motivo: req.body.motivo
    });
    res.set('X-DB-Engine', engine);
    res.status(200).json({
        ok: true,
        message: data.mensaje,
        data: { ...data, motor: engine }
    });
}