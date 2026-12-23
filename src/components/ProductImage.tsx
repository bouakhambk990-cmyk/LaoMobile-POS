import { useEffect, useState } from 'react';
import { Headphones, Smartphone } from 'lucide-react';
import type { ProductCategory } from '../types';

interface ProductImageProps {
  src?: string;
  alt: string;
  category?: ProductCategory;
  className?: string;
}

export function ProductImage({
  src,
  alt,
  category = 'smartphone',
  className = 'w-full h-full object-cover',
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200/80 dark:from-slate-800 dark:to-slate-900 text-slate-400 dark:text-slate-500 p-4 select-none">
        {category === 'accessory' ? (
          <Headphones className="w-9 h-9 stroke-[1.5]" />
        ) : (
          <Smartphone className="w-9 h-9 stroke-[1.5]" />
        )}
        <span className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400 text-center line-clamp-1 max-w-full">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
