import { Monitor, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useThemeChoice, type ThemeChoice } from '@/design';

const options: readonly { value: ThemeChoice; label: string; icon: ReactNode }[] = [
  { value: 'light', label: 'فاتح', icon: <Sun /> },
  { value: 'dark', label: 'داكن', icon: <Moon /> },
  { value: 'system', label: 'كالنظام', icon: <Monitor /> },
];

/** Light, dark, or as the system: three radio buttons drawn as chips. */
export function ThemeSwitch() {
  const [choice, setChoice] = useThemeChoice();
  return (
    <fieldset className="flex gap-2">
      <legend className="sr-only">المظهر</legend>
      {options.map((option) => (
        <label key={option.value} className="relative">
          <input
            type="radio"
            name="theme"
            value={option.value}
            checked={choice === option.value}
            onChange={() => setChoice(option.value)}
            className="peer sr-only"
          />
          <span className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-12 border border-line bg-panel px-4 text-15 font-medium text-ink-2 transition-colors select-none peer-checked:border-transparent peer-checked:bg-ink peer-checked:text-panel peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
            {option.icon}
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
