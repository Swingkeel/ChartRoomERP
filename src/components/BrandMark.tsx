import React, { useEffect, useState } from 'react';
import { Compass } from 'lucide-react';
import { DEFAULT_COMPANY_NAME, getCompanyInitials } from '../lib/branding.ts';

interface BrandMarkProps {
  companyName: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; icon: string; text: string }> = {
  sm: { box: 'w-7 h-7 rounded-md', icon: 'w-4 h-4', text: 'text-xs' },
  md: { box: 'w-10 h-10 rounded-lg', icon: 'w-5 h-5', text: 'text-sm' },
  lg: { box: 'w-12 h-12 rounded-xl', icon: 'w-6 h-6', text: 'text-base' },
};

export const BrandMark: React.FC<BrandMarkProps> = ({
  companyName,
  logoUrl,
  size = 'md',
}) => {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [logoUrl]);

  const dims = SIZE_CLASSES[size];

  if (logoUrl && !imageError) {
    return (
      <img
        src={logoUrl}
        alt={`${companyName} logo`}
        referrerPolicy="no-referrer"
        onError={() => setImageError(true)}
        className={`${dims.box} object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0`}
      />
    );
  }

  const isDefaultBrand = companyName.trim().toLowerCase() === DEFAULT_COMPANY_NAME.toLowerCase();

  return (
    <div
      className={`${dims.box} bg-sky-700 text-white flex items-center justify-center shrink-0 font-display font-semibold tracking-tight`}
      aria-hidden="true"
    >
      {isDefaultBrand ? (
        <Compass className={dims.icon} />
      ) : (
        <span className={dims.text}>{getCompanyInitials(companyName)}</span>
      )}
    </div>
  );
};
