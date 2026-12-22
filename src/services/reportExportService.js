import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const MONEY_FMT = '$#,##0.00';
const COLORS = {
    navy: '#1E293B',
    navyExcel: 'FF1E293B',
    accent: '#C2410C',
    zebraExcel: 'FFF8FAFC',
    borderExcel: 'FFCBD5E1',
    text: '#0F172A',
    muted: '#64748B',
    line: '#E2E8F0'
};

function sanitizeExcelText(value) {
    if (value === null || value === undefined) return '';
    const str = String(value);
    return /^[=+\-@]/.test(str) ? `'${str}` : str;
}

function fmtMoney(value) {
    return new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: 'MXN'
    }).format(Number(value ?? 0));
}

function fmtDateTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Mexico_City',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).format(d);
}

function styleHeaderRow(row) {
    row.height = 24;
    row.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: COLORS.navyExcel }
        };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
        cell.border = {
            bottom: { style: 'thin', color: { argb: COLORS.borderExcel } }
        };
    });
}

function styleDataRows(sheet, startRow = 2) {
    for (let i = startRow; i <= sheet.rowCount; i += 1) {
        const row = sheet.getRow(i);
        const isEven = (i - startRow) % 2 === 1;
        row.eachCell((cell) => {
            cell.font = { size: 9.5, color: { argb: 'FF0F172A' } };
            cell.alignment = { vertical: 'middle' };
            if (isEven) {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: COLORS.zebraExcel }
                };
            }
            cell.border = {
                bottom: { style: 'hair', color: { argb: COLORS.borderExcel } }
            };
        });
    }
}

export async function generarExcelReportes(res, { ocupacion, metodos, reservaciones }) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Taquilla El Mago';
    wb.created = new Date();

    // Hoja 1: Ocupacion por evento
    const wsOcup = wb.addWorksheet('Ocupacion', {
        views: [{ state: 'frozen', ySplit: 1 }]
    });
    wsOcup.columns = [
        { header: 'Evento', key: 'evento', width: 32 },
        { header: 'Categoría', key: 'categoria', width: 16 },
        { header: 'Fecha', key: 'fechaEvento', width: 13 },
        { header: 'Hora', key: 'horaInicio', width: 10 },
        { header: 'Estado', key: 'estadoEvento', width: 14 },
        { header: 'Recinto', key: 'recinto', width: 24 },
        { header: 'Capacidad', key: 'capacidadTotal', width: 11 },
        { header: 'Vendidos', key: 'asientosVendidos', width: 10 },
        { header: 'Disponibles', key: 'asientosDisponibles', width: 12 },
        { header: 'Bloqueados', key: 'asientosBloqueados', width: 11 },
        { header: 'Ocupación %', key: 'porcentajeOcupacion', width: 13 },
        { header: 'Ingresos', key: 'ingresosTotales', width: 15 }
    ];
    styleHeaderRow(wsOcup.getRow(1));
    for (const r of ocupacion) {
        wsOcup.addRow({
            evento: sanitizeExcelText(r.evento),
            categoria: sanitizeExcelText(r.categoria),
            fechaEvento: r.fechaEvento,
            horaInicio: r.horaInicio?.slice(0, 5) ?? '',
            estadoEvento: r.estadoEvento,
            recinto: sanitizeExcelText(r.recinto),
            capacidadTotal: r.capacidadTotal,
            asientosVendidos: r.asientosVendidos,
            asientosDisponibles: r.asientosDisponibles,
            asientosBloqueados: r.asientosBloqueados,
            porcentajeOcupacion: Number(r.porcentajeOcupacion ?? 0) / 100,
            ingresosTotales: Number(r.ingresosTotales ?? 0)
        });
    }
    wsOcup.getColumn('porcentajeOcupacion').numFmt = '0.00%';
    wsOcup.getColumn('ingresosTotales').numFmt = MONEY_FMT;
    styleDataRows(wsOcup);

    // Hoja 2: Metodos de pago
    const wsMet = wb.addWorksheet('MetodosPago', {
        views: [{ state: 'frozen', ySplit: 1 }]
    });
    wsMet.columns = [
        { header: 'Método de pago', key: 'nombreMetodo', width: 28 },
        { header: 'Comisión %', key: 'comisionPorcentaje', width: 12 },
        { header: 'Boletos pagados', key: 'totalReservacionesPagadas', width: 16 },
        { header: 'Subtotales', key: 'sumaSubtotales', width: 15 },
        { header: 'Cargos servicio', key: 'sumaCargosServicio', width: 16 },
        { header: 'Total pagado', key: 'sumaTotalPagado', width: 15 },
        { header: 'Ticket promedio', key: 'ticketPromedio', width: 16 }
    ];
    styleHeaderRow(wsMet.getRow(1));
    for (const m of metodos) {
        wsMet.addRow({
            nombreMetodo: sanitizeExcelText(m.nombreMetodo),
            comisionPorcentaje: Number(m.comisionPorcentaje ?? 0) / 100,
            totalReservacionesPagadas: m.totalReservacionesPagadas,
            sumaSubtotales: Number(m.sumaSubtotales ?? 0),
            sumaCargosServicio: Number(m.sumaCargosServicio ?? 0),
            sumaTotalPagado: Number(m.sumaTotalPagado ?? 0),
            ticketPromedio: Number(m.ticketPromedio ?? 0)
        });
    }
    wsMet.getColumn('comisionPorcentaje').numFmt = '0.00%';
    ['sumaSubtotales', 'sumaCargosServicio', 'sumaTotalPagado', 'ticketPromedio'].forEach((k) => {
        wsMet.getColumn(k).numFmt = MONEY_FMT;
    });
    styleDataRows(wsMet);

    // Hoja 3: Reservaciones filtradas
    const wsRes = wb.addWorksheet('Reservaciones', {
        views: [{ state: 'frozen', ySplit: 1 }]
    });
    wsRes.columns = [
        { header: 'Folio', key: 'folio', width: 22 },
        { header: 'Cliente', key: 'cliente', width: 24 },
        { header: 'Correo', key: 'correoCliente', width: 26 },
        { header: 'Evento', key: 'evento', width: 28 },
        { header: 'Zona', key: 'zona', width: 16 },
        { header: 'Asiento', key: 'asiento', width: 10 },
        { header: 'Método', key: 'metodoPago', width: 22 },
        { header: 'Subtotal', key: 'subtotal', width: 13 },
        { header: 'Cargo serv.', key: 'cargoServicio', width: 13 },
        { header: 'Total', key: 'totalPagar', width: 13 },
        { header: 'Estado', key: 'estado', width: 13 },
        { header: 'Fecha', key: 'creadoEn', width: 18 },
        { header: 'Motivo cancelación', key: 'motivoCancelacion', width: 28 }
    ];
    styleHeaderRow(wsRes.getRow(1));
    for (const r of reservaciones) {
        wsRes.addRow({
            folio: r.folio,
            cliente: sanitizeExcelText(r.cliente),
            correoCliente: sanitizeExcelText(r.correoCliente),
            evento: sanitizeExcelText(r.evento),
            zona: sanitizeExcelText(r.zona),
            asiento: r.asiento,
            metodoPago: sanitizeExcelText(r.metodoPago),
            subtotal: Number(r.subtotal ?? 0),
            cargoServicio: Number(r.cargoServicio ?? 0),
            totalPagar: Number(r.totalPagar ?? 0),
            estado: r.estado,
            creadoEn: fmtDateTime(r.creadoEn),
            motivoCancelacion: sanitizeExcelText(r.motivoCancelacion ?? '')
        });
    }
    ['subtotal', 'cargoServicio', 'totalPagar'].forEach((k) => {
        wsRes.getColumn(k).numFmt = MONEY_FMT;
    });
    styleDataRows(wsRes);

    await wb.xlsx.write(res);
    res.end();
}

export async function generarExcelHistorialPrecios(res, { historial }) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Taquilla El Mago';
    wb.created = new Date();

    const ws = wb.addWorksheet('HistorialPrecios', {
        views: [{ state: 'frozen', ySplit: 1 }]
    });
    ws.columns = [
        { header: 'Fecha cambio', key: 'fechaCambio', width: 19 },
        { header: 'Evento', key: 'evento', width: 30 },
        { header: 'Zona', key: 'zona', width: 18 },
        { header: 'Precio anterior', key: 'precioAnterior', width: 15 },
        { header: 'Precio nuevo', key: 'precioNuevo', width: 15 },
        { header: 'Cuenta técnica', key: 'usuarioBd', width: 22 },
        { header: 'Responsable', key: 'usuarioApp', width: 26 }
    ];
    styleHeaderRow(ws.getRow(1));
    for (const h of historial) {
        ws.addRow({
            fechaCambio: fmtDateTime(h.fechaCambio),
            evento: sanitizeExcelText(h.evento),
            zona: sanitizeExcelText(h.zona),
            precioAnterior: Number(h.precioAnterior ?? 0),
            precioNuevo: Number(h.precioNuevo ?? 0),
            usuarioBd: sanitizeExcelText(h.usuarioBd),
            usuarioApp: sanitizeExcelText(h.usuarioApp ?? '-')
        });
    }
    ws.getColumn('precioAnterior').numFmt = MONEY_FMT;
    ws.getColumn('precioNuevo').numFmt = MONEY_FMT;
    styleDataRows(ws);

    await wb.xlsx.write(res);
    res.end();
}

function drawPdfHeader(doc, title, subtitle) {
    doc.rect(0, 0, doc.page.width, 64).fill(COLORS.navy);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16)
        .text('TAQUILLA EL MAGO', 40, 18);
    doc.font('Helvetica').fontSize(9.5).fillColor('#CBD5E1')
        .text(`${title}  ·  ${subtitle}`, 40, 40);
    doc.rect(0, 64, doc.page.width, 3).fill(COLORS.accent);
    doc.fillColor(COLORS.text).y = 82;
}

function drawPdfTable(doc, headers, rows, colWidths, startX = 40) {
    const drawHeader = () => {
        const y = doc.y;
        const totalW = colWidths.reduce((a, b) => a + b, 0);
        doc.rect(startX, y, totalW, 18).fill(COLORS.navy);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
        let x = startX;
        headers.forEach((h, i) => {
            doc.text(h, x + 4, y + 5, { width: colWidths[i] - 8, ellipsis: true });
            x += colWidths[i];
        });
        doc.y = y + 20;
    };

    drawHeader();
    doc.font('Helvetica').fontSize(7.2).fillColor(COLORS.text);

    rows.forEach((cells, idx) => {
        if (doc.y + 18 > doc.page.height - 40) {
            doc.addPage();
            doc.y = 40;
            drawHeader();
            doc.font('Helvetica').fontSize(7.2).fillColor(COLORS.text);
        }
        const y = doc.y;
        const totalW = colWidths.reduce((a, b) => a + b, 0);
        if (idx % 2 === 1) {
            doc.rect(startX, y, totalW, 16).fill('#F8FAFC');
            doc.fillColor(COLORS.text);
        }
        let x = startX;
        cells.forEach((val, i) => {
            doc.text(String(val ?? ''), x + 4, y + 4, {
                width: colWidths[i] - 8,
                ellipsis: true,
                lineBreak: false
            });
            x += colWidths[i];
        });
       doc.moveTo(startX, y + 16).lineTo(startX + totalW, y + 16)
            .strokeColor(COLORS.line).lineWidth(0.5).stroke();
        doc.y = y + 16;
    });
    doc.x = startX; // <-- aquí
}

export function generarPdfReportes(res, { ocupacion, reservaciones, filtrosText }) {
    const doc = new PDFDocument({ size: 'LETTER', layout: 'landscape', margin: 40 });
    doc.pipe(res);

    const generado = fmtDateTime(new Date().toISOString());
    drawPdfHeader(doc, 'Reporte de ventas y ocupación', `Generado: ${generado}`);

    const totalVendidos = ocupacion.reduce((s, e) => s + Number(e.asientosVendidos || 0), 0);
    const totalIngresos = ocupacion.reduce((s, e) => s + Number(e.ingresosTotales || 0), 0);

    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted)
        .text(`Filtros: ${filtrosText || 'Sin filtros'}`, 40, doc.y);
    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.text)
        .text(`Eventos: ${ocupacion.length}   |   Boletos vendidos: ${totalVendidos}   |   Ingresos totales: ${fmtMoney(totalIngresos)}`);
    doc.moveDown(0.8);

    doc.font('Helvetica-Bold').fontSize(10).text('1. Ocupación por evento');
    doc.moveDown(0.3);
    drawPdfTable(
        doc,
        ['Evento', 'Fecha', 'Estado', 'Recinto', 'Vend/Disp', 'Ocupación', 'Ingresos'],
        ocupacion.map((e) => [
            e.evento,
            e.fechaEvento,
            e.estadoEvento,
            e.recinto,
            `${e.asientosVendidos} / ${e.asientosDisponibles}`,
            `${Number(e.porcentajeOcupacion ?? 0).toFixed(2)}%`,
            fmtMoney(e.ingresosTotales)
        ]),
        [195, 72, 72, 145, 70, 68, 90]
    );

    doc.moveDown(1);
    doc.font('Helvetica-Bold').fontSize(10).text(`2. Detalle de reservaciones (${reservaciones.length})`, 40, doc.y);
    doc.moveDown(0.3);
    drawPdfTable(
        doc,
        ['Folio', 'Cliente', 'Evento', 'Zona / Asiento', 'Método', 'Total', 'Estado', 'Fecha'],
        reservaciones.map((r) => [
            r.folio,
            r.cliente,
            r.evento,
            `${r.zona} · ${r.asiento}`,
            r.metodoPago,
            fmtMoney(r.totalPagar),
            r.estado,
            fmtDateTime(r.creadoEn)
        ]),
        [110, 105, 130, 88, 95, 62, 54, 68]
    );

    doc.end();
}

export function generarPdfHistorialPrecios(res, { historial }) {
    const doc = new PDFDocument({ size: 'LETTER', layout: 'landscape', margin: 40 });
    doc.pipe(res);

    const generado = fmtDateTime(new Date().toISOString());
    drawPdfHeader(doc, 'Auditoría: historial de precios', `Generado: ${generado}`);

    drawPdfTable(
        doc,
        ['Fecha', 'Evento', 'Zona', 'Precio anterior', 'Precio nuevo', 'Cuenta técnica', 'Responsable'],
        historial.map((h) => [
            fmtDateTime(h.fechaCambio),
            h.evento,
            h.zona,
            fmtMoney(h.precioAnterior),
            fmtMoney(h.precioNuevo),
            h.usuarioBd,
            h.usuarioApp ?? '-'
        ]),
        [95, 175, 95, 78, 78, 95, 96]
    );

    doc.end();
}

