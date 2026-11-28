(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ColombiaCalendar = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const COLOMBIA_TIMEZONE = 'America/Bogota';
  const DEFAULT_FOLLOWUP_BUSINESS_DAYS = 3;
  const MAX_AUTO_FOLLOWUP_TOUCHES = 2;

  const holidayCache = new Map();

  /**
   * Convierte una fecha (Date, ISO string o YYYY-MM-DD) a YYYY-MM-DD en hora oficial de Colombia (America/Bogota).
   */
  function toColombiaDateStr(dateInput = new Date()) {
    if (dateInput === null || dateInput === undefined || dateInput === '') return null;

    if (typeof dateInput === 'string') {
      const trimmed = dateInput.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const parsed = parseYmdToUtcDate(trimmed);
        return parsed ? trimmed : null;
      }
    }

    const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;

    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: COLOMBIA_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      const parts = formatter.formatToParts(d);
      const map = {};
      for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = p.value;
      }
      if (map.year && map.month && map.day) {
        return `${map.year}-${map.month}-${map.day}`;
      }
    } catch (_) {}

    // Fallback seguro a UTC-5 (Colombia no tiene horario de verano)
    const bogota = new Date(d.getTime() - 5 * 60 * 60 * 1000);
    const yyyy = bogota.getUTCFullYear();
    const mm = String(bogota.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(bogota.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function getColombiaTodayStr() {
    return toColombiaDateStr(new Date());
  }

  function parseYmdToUtcDate(ymd) {
    if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== m - 1 ||
      dt.getUTCDate() !== d
    ) {
      return null;
    }
    return dt;
  }

  function utcDateToYmd(utcDate) {
    const yyyy = utcDate.getUTCFullYear();
    const mm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(utcDate.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function addCalendarDaysYmd(ymd, days) {
    const dt = parseYmdToUtcDate(ymd);
    if (!dt) return null;
    dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
    return utcDateToYmd(dt);
  }

  function getDayOfWeekYmd(ymd) {
    const dt = parseYmdToUtcDate(ymd);
    return dt ? dt.getUTCDay() : null;
  }

  /**
   * Domingo de Pascua gregoriano (algoritmo Meeus/Jones/Butcher) en UTC.
   */
  function getEasterSundayUTC(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(year, month - 1, day));
  }

  function addDaysUTC(utcDate, days) {
    const copy = new Date(utcDate.getTime());
    copy.setUTCDate(copy.getUTCDate() + days);
    return copy;
  }

  /**
   * Ley Emiliani (Ley 51 de 1983): si no cae lunes, se traslada al lunes siguiente.
   */
  function moveToNextMondayUTC(utcDate) {
    const dow = utcDate.getUTCDay();
    if (dow === 1) return new Date(utcDate.getTime());
    if (dow === 0) return addDaysUTC(utcDate, 1);
    return addDaysUTC(utcDate, 8 - dow);
  }

  function addHoliday(map, dateStr, name) {
    if (map.has(dateStr)) {
      const existing = map.get(dateStr);
      if (!existing.includes(name)) {
        map.set(dateStr, `${existing} / ${name}`);
      }
    } else {
      map.set(dateStr, name);
    }
  }

  /**
   * Calcula todos los festivos oficiales de Colombia para un año (18 festivos nacionales).
   * Retorna Map<'YYYY-MM-DD', string>.
   */
  function getColombianHolidays(year) {
    const y = Number(year);
    if (!Number.isInteger(y) || y < 1900 || y > 2200) {
      return new Map();
    }
    if (holidayCache.has(y)) {
      return holidayCache.get(y);
    }

    const map = new Map();

    // 1. Festivos fijos (inamovibles)
    const fixedHolidays = [
      [1, 1, 'Año Nuevo'],
      [5, 1, 'Día del Trabajo'],
      [7, 20, 'Día de la Independencia'],
      [8, 7, 'Batalla de Boyacá'],
      [12, 8, 'Inmaculada Concepción'],
      [12, 25, 'Navidad']
    ];
    for (const [m, d, name] of fixedHolidays) {
      addHoliday(map, utcDateToYmd(new Date(Date.UTC(y, m - 1, d))), name);
    }

    // 2. Semana Santa (relativos a Pascua, sin traslado)
    const easter = getEasterSundayUTC(y);
    addHoliday(map, utcDateToYmd(addDaysUTC(easter, -3)), 'Jueves Santo');
    addHoliday(map, utcDateToYmd(addDaysUTC(easter, -2)), 'Viernes Santo');

    // 3. Festivos trasladables al siguiente lunes (Ley Emiliani)
    const emilianiFixed = [
      [1, 6, 'Día de los Reyes Magos'],
      [3, 19, 'Día de San José'],
      [6, 29, 'San Pedro y San Pablo'],
      [8, 15, 'Asunción de la Virgen'],
      [10, 12, 'Día de la Diversidad Étnica y Cultural'],
      [11, 1, 'Todos los Santos'],
      [11, 11, 'Independencia de Cartagena']
    ];
    for (const [m, d, name] of emilianiFixed) {
      const moved = moveToNextMondayUTC(new Date(Date.UTC(y, m - 1, d)));
      addHoliday(map, utcDateToYmd(moved), name);
    }

    // 4. Festivos religiosos dependientes de Pascua + Ley Emiliani
    addHoliday(map, utcDateToYmd(moveToNextMondayUTC(addDaysUTC(easter, 39))), 'Ascensión del Señor');
    addHoliday(map, utcDateToYmd(moveToNextMondayUTC(addDaysUTC(easter, 60))), 'Corpus Christi');
    addHoliday(map, utcDateToYmd(moveToNextMondayUTC(addDaysUTC(easter, 68))), 'Sagrado Corazón de Jesús');

    holidayCache.set(y, map);
    return map;
  }

  function getColombianHolidaysList(year) {
    const map = getColombianHolidays(year);
    return Array.from(map.entries())
      .map(([date, name]) => ({ date, name }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function getHolidayName(dateInput) {
    const ymd = toColombiaDateStr(dateInput);
    if (!ymd) return null;
    const year = Number(ymd.slice(0, 4));
    const holidays = getColombianHolidays(year);
    return holidays.get(ymd) || null;
  }

  function isColombianHoliday(dateInput) {
    return Boolean(getHolidayName(dateInput));
  }

  /**
   * Un día es hábil en Colombia si es lunes-viernes (excluye sábados y domingos) y no es festivo nacional.
   */
  function isBusinessDay(dateInput) {
    const ymd = toColombiaDateStr(dateInput);
    if (!ymd) return false;
    const dow = getDayOfWeekYmd(ymd);
    if (dow === null || dow === 0 || dow === 6) return false;
    return !isColombianHoliday(ymd);
  }

  function getNonBusinessReason(dateInput) {
    const ymd = toColombiaDateStr(dateInput);
    if (!ymd) return null;
    const holidayName = getHolidayName(ymd);
    if (holidayName) return `Festivo (${holidayName})`;
    const dow = getDayOfWeekYmd(ymd);
    if (dow === 6) return 'Sábado';
    if (dow === 0) return 'Domingo';
    return null;
  }

  /**
   * Devuelve el día hábil igual o posterior (si includeSelf = true) o estrictamente posterior (includeSelf = false).
   */
  function nextBusinessDay(dateInput, includeSelf = true) {
    const startYmd = toColombiaDateStr(dateInput);
    if (!startYmd) return null;
    let current = includeSelf ? startYmd : addCalendarDaysYmd(startYmd, 1);
    for (let i = 0; i < 30; i++) {
      if (isBusinessDay(current)) return current;
      current = addCalendarDaysYmd(current, 1);
    }
    return current;
  }

  /**
   * Suma N días hábiles completos en Colombia (por defecto 3 = 72h hábiles).
   * Si la fecha base cae en sábado, domingo o festivo, el conteo inicia en el siguiente día hábil.
   */
  function addBusinessDays(dateInput, businessDays = DEFAULT_FOLLOWUP_BUSINESS_DAYS) {
    const baseYmd = toColombiaDateStr(dateInput);
    if (!baseYmd) return null;
    let current = nextBusinessDay(baseYmd, true);
    const target = Number(businessDays) || 0;
    if (target <= 0) return current;

    let added = 0;
    while (added < target) {
      current = addCalendarDaysYmd(current, 1);
      if (isBusinessDay(current)) {
        added++;
      }
    }
    return current;
  }

  /**
   * Cuenta los días hábiles con signo entre fromDateInput (exclusivo) y toDateInput (inclusivo).
   * Retorna 0 si coinciden, positivo si to > from, negativo si to < from.
   */
  function countBusinessDaysBetween(fromDateInput, toDateInput) {
    const fromYmd = toColombiaDateStr(fromDateInput);
    const toYmd = toColombiaDateStr(toDateInput);
    if (!fromYmd || !toYmd) return null;
    if (fromYmd === toYmd) return 0;

    if (fromYmd < toYmd) {
      let cur = addCalendarDaysYmd(fromYmd, 1);
      let count = 0;
      while (cur <= toYmd) {
        if (isBusinessDay(cur)) count++;
        cur = addCalendarDaysYmd(cur, 1);
      }
      return count;
    }

    let cur = addCalendarDaysYmd(toYmd, 1);
    let count = 0;
    while (cur <= fromYmd) {
      if (isBusinessDay(cur)) count++;
      cur = addCalendarDaysYmd(cur, 1);
    }
    return -count;
  }

  /**
   * Lista los días no hábiles (sábados, domingos y festivos) saltados desde fromDateInput (inclusive)
   * hasta toDateInput (exclusivo).
   */
  function getSkippedNonBusinessDays(fromDateInput, toDateInput) {
    const fromYmd = toColombiaDateStr(fromDateInput);
    const toYmd = toColombiaDateStr(toDateInput);
    if (!fromYmd || !toYmd || fromYmd >= toYmd) return [];

    const skipped = [];
    let cur = fromYmd;
    while (cur < toYmd) {
      const reason = getNonBusinessReason(cur);
      if (reason) {
        const holidayName = getHolidayName(cur);
        skipped.push({
          date: cur,
          reason,
          isHoliday: Boolean(holidayName),
          holidayName: holidayName || null
        });
      }
      cur = addCalendarDaysYmd(cur, 1);
    }
    return skipped;
  }

  function getNextColombianHoliday(fromDateInput = getColombiaTodayStr()) {
    const fromYmd = toColombiaDateStr(fromDateInput) || getColombiaTodayStr();
    const year = Number(fromYmd.slice(0, 4));
    const currentYearList = getColombianHolidaysList(year);
    const match = currentYearList.find((h) => h.date >= fromYmd);
    if (match) return match;
    const nextYearList = getColombianHolidaysList(year + 1);
    return nextYearList[0] || null;
  }

  function formatShortDateCO(dateInput) {
    const ymd = toColombiaDateStr(dateInput);
    if (!ymd) return '';
    const dt = parseYmdToUtcDate(ymd);
    if (!dt) return ymd;
    try {
      return new Intl.DateTimeFormat('es-CO', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC'
      })
        .format(dt)
        .replace(/\./g, '');
    } catch (_) {
      return ymd;
    }
  }

  return {
    COLOMBIA_TIMEZONE,
    DEFAULT_FOLLOWUP_BUSINESS_DAYS,
    MAX_AUTO_FOLLOWUP_TOUCHES,
    toColombiaDateStr,
    getColombiaTodayStr,
    addCalendarDaysYmd,
    getDayOfWeekYmd,
    getColombianHolidays,
    getColombianHolidaysList,
    getHolidayName,
    isColombianHoliday,
    isBusinessDay,
    getNonBusinessReason,
    nextBusinessDay,
    addBusinessDays,
    countBusinessDaysBetween,
    getSkippedNonBusinessDays,
    getNextColombianHoliday,
    formatShortDateCO
  };
});
