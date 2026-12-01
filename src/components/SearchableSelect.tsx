// src/components/SearchableSelect.tsx
import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { ChevronDown, Search, X, Check } from 'lucide-react';

export type SearchableOption = {
  value: string | number;
  label: string;
  description?: string;
  group?: string;
  disabled?: boolean;
};

type Props = {
  options: SearchableOption[];
  value: string | number | null;
  onChange: (value: string | number) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  emptyText?: string;
  clearable?: boolean;
  id?: string;
  'aria-label'?: string;
};

export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = '-- Pilih --',
  searchPlaceholder = 'Cari...',
  disabled = false,
  className = '',
  emptyText = 'Tidak ada hasil',
  clearable = false,
  id,
  'aria-label': ariaLabel,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Filter opsi
  const filtered = useMemo(() => {
    if (!search.trim()) return options;
    const q = search.toLowerCase();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        String(o.value).toLowerCase().includes(q) ||
        (o.description?.toLowerCase().includes(q) ?? false)
    );
  }, [options, search]);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  // Group
  const grouped = useMemo(() => {
    const groups: Record<string, SearchableOption[]> = {};
    filtered.forEach((o) => {
      const g = o.group || '';
      if (!groups[g]) groups[g] = [];
      groups[g].push(o);
    });
    return groups;
  }, [filtered]);

  // Reset saat tutup
  useEffect(() => {
    if (!isOpen) {
      setSearch('');
      setHighlightIdx(0);
    } else {
      const t = setTimeout(() => searchInputRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  // Klik luar
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Auto-scroll ke item highlighted
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, isOpen]);

  const choose = useCallback(
    (v: string | number) => {
      onChange(v);
      setIsOpen(false);
      setTimeout(() => triggerRef.current?.focus(), 0);
    },
    [onChange]
  );

  const handleTriggerKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setIsOpen(true);
    }
  };

  const handleSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = filtered[highlightIdx];
      if (opt && !opt.disabled) choose(opt.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      setIsOpen(false);
    }
  };

  let flatIndex = -1;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Trigger */}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={() => !disabled && setIsOpen((o) => !o)}
        onKeyDown={handleTriggerKey}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        className={`w-full px-3 py-1.5 border border-border rounded-lg bg-surface text-left flex items-center justify-between gap-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent transition-colors ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'hover:border-accent/50'
        }`}
      >
        <span className={`truncate ${!selected ? 'text-text-muted' : 'text-text'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <div className="flex items-center gap-1 flex-shrink-0">
          {clearable && selected && !disabled && (
            <span
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setIsOpen(false);
              }}
              role="button"
              aria-label="Hapus pilihan"
              className="p-0.5 hover:bg-background rounded"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      {/* Dropdown */}
      {isOpen && (
        <div
          className="absolute z-[60] w-full mt-1 bg-surface border border-border rounded-lg shadow-xl overflow-hidden"
          role="listbox"
        >
          {/* Search */}
          <div className="p-2 border-b border-border relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={handleSearchKey}
              placeholder={searchPlaceholder}
              className="w-full pl-8 pr-3 py-1.5 text-sm border border-border rounded focus:outline-none focus:ring-1 focus:ring-accent"
              aria-label="Cari opsi"
              autoComplete="off"
            />
          </div>

          {/* Options */}
          <div ref={listRef} className="max-h-60 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-4 py-3 text-sm text-text-muted text-center">{emptyText}</div>
            ) : (
              Object.entries(grouped).map(([group, items]) => (
                <div key={group}>
                  {group && (
                    <div className="px-3 py-1.5 text-xs font-semibold text-text-muted uppercase bg-background sticky top-0 z-10">
                      {group}
                    </div>
                  )}
                  {items.map((opt) => {
                    flatIndex++;
                    const idx = flatIndex;
                    const isHighlighted = idx === highlightIdx;
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-idx={idx}
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onClick={() => !opt.disabled && choose(opt.value)}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
                          isHighlighted ? 'bg-accent/10' : ''
                        } ${isSelected ? 'text-accent font-medium' : 'text-text'} ${
                          opt.disabled ? 'opacity-40 cursor-not-allowed' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{opt.label}</div>
                          {opt.description && (
                            <div className="text-xs text-text-muted truncate">
                              {opt.description}
                            </div>
                          )}
                        </div>
                        {isSelected && <Check className="w-4 h-4 flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
