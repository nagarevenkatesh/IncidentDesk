import { Monitor, Moon, Sun } from 'lucide-react';

const options = [
  { value: 'light', label: 'Light', Icon: Sun, detail: 'Use the light appearance.' },
  { value: 'dark', label: 'Dark', Icon: Moon, detail: 'Use the dark appearance.' },
  { value: 'system', label: 'System', Icon: Monitor, detail: 'Follow your device appearance.' },
];

export function ThemeOptions({ preference, onChange, compact = false }) {
  return <div className={`theme-options ${compact ? 'theme-options-compact' : ''}`} role="group" aria-label="Appearance preference">
    {options.map(({ value, label, Icon, detail }) => <button type="button" className={`theme-option ${preference === value ? 'theme-option-selected' : ''}`} key={value} aria-pressed={preference === value} aria-label={detail} onClick={() => onChange(value)}>
      <Icon size={compact ? 15 : 18} aria-hidden="true" /><span>{label}</span>
    </button>)}
  </div>;
}
