import React from 'react';

export const LoadingSpinner: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}> = ({ size = 'md', label }) => {
  const sizeClasses = {
    sm: 'w-4 h-4 border-2',
    md: 'w-8 h-8 border-3',
    lg: 'w-12 h-12 border-4',
  };

  return (
    <div className="flex flex-col items-center justify-center p-8 gap-3">
      <div
        className={`${sizeClasses[size]} rounded-full border-blue-500/20 border-t-blue-500 animate-spin`}
      />
      {label && <p className="text-xs text-gray-400 font-medium animate-pulse">{label}</p>}
    </div>
  );
};
