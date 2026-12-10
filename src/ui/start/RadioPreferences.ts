import { createContext } from 'react';
import type { RadioPreference } from '../../app/settings';

export const RadioPreferences = createContext<{
  value: RadioPreference;
  change: (next: RadioPreference) => void;
} | null>(null);
