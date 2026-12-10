import { registerBackgroundOptions, type BackgroundOption, type BackgroundStyle } from '../../app/settings';

const files = [
  ...Object.keys(import.meta.glob('/public/backgrounds/{pixel,handdrawn,oil}/*.webp')),
  ...Object.keys(import.meta.glob('/public/backgrounds/key/{comic,vintage,comic-1,comic-3,comic-4,comic-5,comic-6,vintage-1,vintage-3,vintage-4,vintage-5,vintage-6}.webp')),
];
export function discoverBackgrounds(paths: readonly string[]): BackgroundOption[] {
  return paths.flatMap((path): BackgroundOption[] => {
    const parts = /^\/public\/(backgrounds\/(pixel|handdrawn|oil|key)\/([\w-]+)\.webp)$/.exec(path);
    if (!parts) return [];
    const [, url, folder, name] = parts;
    if (folder === 'key') {
      const key = /^(comic|vintage)(?:-([1-6]))?$/.exec(name);
      if (!key) return [];
      const [, rawSkin, number] = key;
      if (number === '2') return [];
      const skin = rawSkin as Extract<BackgroundStyle, 'comic' | 'vintage'>;
      return [{
        id: `key-${name}`,
        url,
        style: skin,
        label: number ? `${skin} ${number}` : skin,
        menuOnly: true,
        keyRole: number === '6' ? 'victory' : number ? 'start' : 'canonical',
      }];
    }
    const style = folder as Exclude<BackgroundStyle, 'comic' | 'vintage'>;
    return [{id:`${style}-${name}`, url, style, label:name}];
  });
}
registerBackgroundOptions(discoverBackgrounds(files));
