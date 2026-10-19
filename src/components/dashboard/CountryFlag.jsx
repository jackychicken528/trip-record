import { useState } from 'react';
import { Globe2 } from 'lucide-react';
import { getCountryName } from '../../lib/countryLabels';
import { normalizeCountryCode } from '../../lib/countryCodes';
import flagCodes from '../../assets/countryFlagCodes.json';

const availableCodes = new Set(flagCodes);

export default function CountryFlag({
  country,
  className = '',
  decorative = false,
}) {
  const code = normalizeCountryCode(country);
  const [failed, setFailed] = useState(false);
  const available = availableCodes.has(code);
  const label = decorative ? undefined : getCountryName(code);

  return (
    <span
      className={`country-flag ${className}`}
      role={decorative ? undefined : 'img'}
      aria-label={label}
      aria-hidden={decorative || undefined}
      title={getCountryName(code)}
    >
      {available && !failed ? (
        <img
          src={`/flags/${code.toLowerCase()}.svg`}
          alt=""
          onError={() => setFailed(true)}
        />
      ) : (
        <Globe2 className="h-3/5 w-3/5" aria-hidden="true" />
      )}
    </span>
  );
}
