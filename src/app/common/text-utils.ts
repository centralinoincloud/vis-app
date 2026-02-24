export function initials(text: string): string {

  if (!text.trim())
    return '';

  const parts: string[] = text
    .split(' ')
    .filter(part => !part.match(/^\*\d+/))
    .map(part => {
      part = part.replace(/[^a-zA-Z0-9]/g, '');
      return part.slice(0, Math.min(2, part.length));
    })
    .filter(part => part.length > 0);

  return (parts.length == 1 ? parts[0] : parts.length > 1 ? parts[0][0] + parts[1][0] : '').toUpperCase();
}

export function color(text: string): string {

  if (!text.trim())
    return '';

  let hash = 0;

  for (let i = 0; i < text.length; i++) {
    hash = text.charCodeAt(i) + ((hash << 5) - hash);
    hash = hash & hash;
  }

  let color = '#';

  for (let i = 0; i < 3; i++) {
    let value = ('00' + ((hash >> (i * 8)) & 255).toString(16));
    color += value.substring(value.length - 2);
  }

  return color;
}
