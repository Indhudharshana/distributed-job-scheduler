import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';

export const JsonViewer: React.FC<{
  data: unknown;
  maxHeight?: string;
  title?: string;
}> = ({ data, maxHeight = 'max-h-64', title }) => {
  const [copied, setCopied] = useState(false);

  const formatted = JSON.stringify(data, null, 2);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative rounded-xl border border-[#1e293b] bg-[#070b14] overflow-hidden text-xs">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#1e293b] bg-[#0d131f]">
        <span className="font-mono text-gray-400 font-medium">{title || 'JSON Payload'}</span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-200 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400 font-medium">Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className={`p-4 overflow-auto font-mono text-gray-300 leading-relaxed ${maxHeight}`}>
        <code>{formatted}</code>
      </pre>
    </div>
  );
};
