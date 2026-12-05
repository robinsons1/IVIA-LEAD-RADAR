/**
 * Normaliza números telefónicos en Colombia y detecta si son líneas móviles aptas para WhatsApp
 */
function normalizeColombianPhone(rawPhone) {
  if (!rawPhone) {
    return { raw: '', clean: '', e164: '', isWhatsappMobile: false, phoneType: 'none' };
  }
  const digits = String(rawPhone).replace(/\D/g, '');
  let localDigits = digits;

  if (localDigits.startsWith('57') && localDigits.length >= 12) {
    localDigits = localDigits.slice(2);
  }

  // Celulares en Colombia: 10 dígitos y empiezan por 3 (300 - 359)
  const isMobile = localDigits.length === 10 && /^3[0-5]\d{8}$/.test(localDigits);
  // Fijos en Colombia con indicativo 60X (10 dígitos) o 7 dígitos locales
  const isLandline =
    (localDigits.length === 10 && /^60[1-8]\d{7}$/.test(localDigits)) ||
    localDigits.length === 7;

  let e164 = '';
  if (isMobile || (localDigits.length === 10 && localDigits.startsWith('60'))) {
    e164 = `57${localDigits}`;
  } else if (digits.length >= 10) {
    e164 = digits.startsWith('57') ? digits : `57${digits}`;
  }

  return {
    raw: String(rawPhone).trim(),
    clean: localDigits,
    e164,
    isWhatsappMobile: isMobile,
    phoneType: isMobile ? 'mobile' : isLandline ? 'landline' : digits ? 'other' : 'none'
  };
}

module.exports = {
  normalizeColombianPhone
};
