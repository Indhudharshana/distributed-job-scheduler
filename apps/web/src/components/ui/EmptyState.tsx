import React from 'react';
import { FolderOpen } from 'lucide-react';
import { Button } from './index.js';

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionText?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}> = ({ title, description, actionText, onAction, icon }) => {
  return (
    <div className="flex flex-col items-center justify-center p-12 text-center border-2 border-dashed border-[#1e293b] rounded-2xl bg-[#0b0f19]">
      <div className="p-4 mb-4 rounded-2xl bg-[#131b2e] text-blue-400 border border-blue-500/10">
        {icon || <FolderOpen className="w-8 h-8" />}
      </div>
      <h4 className="text-base font-semibold text-gray-200">{title}</h4>
      <p className="max-w-sm mt-1.5 text-xs text-gray-400 leading-relaxed">{description}</p>
      {actionText && onAction && (
        <div className="mt-6">
          <Button size="sm" onClick={onAction}>
            {actionText}
          </Button>
        </div>
      )}
    </div>
  );
};
