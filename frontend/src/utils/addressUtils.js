/**
 * addressUtils.js
 * Parses and formats Polish & international address strings into standard clean lines:
 * Line 1: Street name followed by house number, then apartment number if available (e.g. "ul. Przykładowa 10/2")
 * Line 2: Postal code and City (e.g. "00-001 Warszawa")
 * Line 3: Country (e.g. "Polska", "United Kingdom", "Germany")
 */

export const parseAddressComponents = (addrStr, fallbackPostal = '', fallbackCity = '', fallbackCountry = '') => {
  if (!addrStr && !fallbackPostal && !fallbackCity) {
    return { street: '', postalCode: '', city: '', country: fallbackCountry || '', lines: [] };
  }

  let str = String(addrStr || '').trim();
  let postalCode = String(fallbackPostal || '').trim();
  let city = String(fallbackCity || '').trim();
  let country = String(fallbackCountry || '').trim();

  // 1. Extract and standardize Country
  const isCountryStr = (s) => {
    return /^(polska|poland|pl|wielka brytania|united kingdom|uk|gb|england|anglia|niemcy|germany|deutschland|de|usa|stany zjednoczone|united states|united states of america|us|francja|france|fr|czechy|czechia|czech republic|cz|słowacja|slovakia|sk|włochy|italy|italia|it|hiszpania|spain|espania|es|holandia|netherlands|nl|irlandia|ireland|ie)$/i.test(s.trim());
  };

  const getStandardCountry = (s) => {
    const l = s.toLowerCase().trim();
    if (/^(polska|poland|pl)$/.test(l)) return 'Polska';
    if (/^(wielka brytania|united kingdom|uk|gb|england|anglia)$/.test(l)) return 'United Kingdom';
    if (/^(niemcy|germany|deutschland|de)$/.test(l)) return 'Germany';
    if (/^(usa|stany zjednoczone|united states|united states of america|us)$/.test(l)) return 'United States';
    if (/^(francja|france|fr)$/.test(l)) return 'France';
    if (/^(czechy|czechia|czech republic|cz)$/.test(l)) return 'Czech Republic';
    if (/^(słowacja|slovakia|sk)$/.test(l)) return 'Slovakia';
    if (/^(włochy|italy|italia|it)$/.test(l)) return 'Italy';
    if (/^(hiszpania|spain|espania|es)$/.test(l)) return 'Spain';
    if (/^(holandia|netherlands|nl)$/.test(l)) return 'Netherlands';
    if (/^(irlandia|ireland|ie)$/.test(l)) return 'Ireland';
    return s;
  };

  // Split into raw parts by commas or newlines
  let parts = str.split(/[,\n]+/).map(p => p.trim()).filter(Boolean);

  // Remove country from parts if present
  for (let i = parts.length - 1; i >= 0; i--) {
    if (isCountryStr(parts[i])) {
      if (!country) country = getStandardCountry(parts[i]);
      parts.splice(i, 1);
    }
  }

  // Detect Postal Codes
  const plPostalMatch = str.match(/\b([0-9]{2}-[0-9]{3})\b/);
  const ukPostalMatch = str.match(/\b([A-Z]{1,2}[0-9][A-Z0-9]?\s*[0-9][A-Z]{2})\b/i);
  const postalMatch = plPostalMatch || ukPostalMatch;

  // Intelligent International Country Inference if not specified
  if (!country) {
    const lowerStr = str.toLowerCase();
    if (ukPostalMatch || /\b(manchester|london|birmingham|leeds|glasgow|edinburgh|liverpool|bristol|belfast|cardiff|newcastle|sheffield|nottingham|oxford|cambridge|reading)\b/i.test(lowerStr) || /\b(t\/a|limited|ltd|uk|gb|england)\b/i.test(lowerStr)) {
      country = 'United Kingdom';
    } else if (/\b(new york|san francisco|los angeles|chicago|miami|austin|seattle|california|texas|florida|usa|united states)\b/i.test(lowerStr)) {
      country = 'United States';
    } else if (/\b(berlin|munich|münchen|frankfurt|hamburg|cologne|köln|stuttgart|düsseldorf|deutschland|germany)\b/i.test(lowerStr)) {
      country = 'Germany';
    } else if (/\b(paris|lyon|marseille|france)\b/i.test(lowerStr)) {
      country = 'France';
    } else if (plPostalMatch || /\b(ul\.|al\.|pl\.|ulica|aleja|plac|os\.|województwo|polska|poland)\b/i.test(lowerStr) || /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(str)) {
      country = 'Polska';
    } else if (fallbackPostal && /\b[0-9]{2}-[0-9]{3}\b/.test(fallbackPostal)) {
      country = 'Polska';
    } else {
      country = fallbackCountry || '';
    }
  }

  // Rejoin without country for positional parsing
  str = parts.join(', ');

  let street = '';

  if (postalMatch) {
    if (!postalCode) postalCode = postalMatch[1].trim();
    const pIdx = str.indexOf(postalMatch[0]);
    const beforePostal = str.substring(0, pIdx).trim().replace(/^,\s*/, '').replace(/,\s*$/, '');
    const afterPostal = str.substring(pIdx + postalMatch[0].length).trim().replace(/^,\s*/, '').replace(/,\s*$/, '');

    if (!beforePostal && afterPostal) {
      // Format: 00-001, Warszawa, ul. Prosta 10/5
      const afterParts = afterPostal.split(/[,\n]+/).map(p => p.trim()).filter(Boolean);
      if (afterParts.length > 1) {
        if (!city) city = afterParts[0];
        street = afterParts.slice(1).join(', ');
      } else {
        // e.g. 03-828 Warszawa
        if (!city) city = afterParts[0];
      }
    } else if (beforePostal && afterPostal) {
      // Format: ul. Prosta 10/5, 00-001 Warszawa OR 80-067 Gdańsk, ul. Równa 19D
      const hasStreetIndBefore = /\b(ul\.|al\.|pl\.|ulica|aleja|plac|rondo|os\.|osiedle|nr|lok|m\.|apt|flat)\b/i.test(beforePostal) || /\d+/.test(beforePostal);
      const hasStreetIndAfter = /\b(ul\.|al\.|pl\.|ulica|aleja|plac|rondo|os\.|osiedle|nr|lok|m\.|apt|flat)\b/i.test(afterPostal) || /\d+/.test(afterPostal);

      if (hasStreetIndBefore && !hasStreetIndAfter) {
        street = beforePostal;
        if (!city) city = afterPostal;
      } else if (!hasStreetIndBefore && hasStreetIndAfter) {
        // e.g. "Gdańsk" before, "ul. Równa 19D" after
        if (!city) city = beforePostal;
        street = afterPostal;
      } else {
        // Default: before is street, after is city
        street = beforePostal;
        if (!city) city = afterPostal;
      }
    } else if (beforePostal && !afterPostal) {
      // Format: ul. Prosta 10/5 Warszawa 00-001
      const beforeParts = beforePostal.split(/[,\n]+/).map(p => p.trim()).filter(Boolean);
      if (beforeParts.length > 1) {
        street = beforeParts.slice(0, -1).join(', ');
        if (!city) city = beforeParts[beforeParts.length - 1];
      } else {
        street = beforePostal;
      }
    }
  } else {
    // No postal code in string
    if (parts.length >= 2) {
      const lastPart = parts[parts.length - 1];
      if (/^[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ\s.-]+$/.test(lastPart) && !/\d/.test(lastPart)) {
        if (!city) city = lastPart;
        street = parts.slice(0, -1).join(', ');
      } else {
        street = parts.join(', ');
      }
    } else {
      street = str;
    }
  }

  // If city is still within street (e.g. "Rondo Daszyńskiego 2C Warsaw")
  if (city) {
    const cityRegex = new RegExp("(?:^|[,\\s]+)" + city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:$|[,\\s]+)", "i");
    street = street.replace(cityRegex, ", ").replace(/^,\s*/, '').replace(/,\s*$/, '').trim();
  }

  // Clean street string:
  let cleanStreet = street
    .replace(/([a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ])(\d+)/g, "$1 $2")
    .replace(/,\s*nr\s*(\d+)/gi, " $1")
    .replace(/\bnr\s*(\d+)/gi, "$1")
    .replace(/,\s*lok\.\s*(\d+)/gi, " lok. $1")
    .replace(/,\s*lokal\s*(\d+)/gi, " lok. $1")
    .replace(/,\s*m\.\s*(\d+)/gi, " m. $1")
    .replace(/\/lok\.\s*(\d+)/gi, " lok. $1")
    .replace(/\s+/g, ' ')
    .replace(/^,\s*/, '')
    .replace(/,\s*$/, '')
    .trim();

  // If street has pattern like "Prosta 62, 54" -> "Prosta 62/54"
  cleanStreet = cleanStreet.replace(/^([a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ\s.-]+)\s+(\d+[a-zA-Z]?),\s*(\d+)$/, "$1 $2/$3");

  // Handle village address without street name (e.g. "121" -> "Jędrzychowice 121")
  if (/^\d+[a-zA-Z]?(\/\d+)?$/.test(cleanStreet) && city) {
    cleanStreet = `${city} ${cleanStreet}`;
  }

  // Normalize City capitalization (e.g. WARSZAWA -> Warszawa)
  if (city && city === city.toUpperCase() && city.length > 2) {
    city = city.charAt(0).toUpperCase() + city.slice(1).toLowerCase();
  }

  const lines = [];
  if (cleanStreet) lines.push(cleanStreet);
  const cityLine = `${postalCode} ${city}`.trim();
  if (cityLine) lines.push(cityLine);
  if (country) lines.push(country);

  return { street: cleanStreet, postalCode, city, country, lines };
};
