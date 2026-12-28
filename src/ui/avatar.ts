const colors = ['#007BBD', '#528500', '#860F9E', '#C03316', '#9F6B04', '#0954A5', '#0B6F6F', '#AE1955'];

/** Initials avatar as an inline SVG data URI, so no image assets are needed. */
export function avatarUrl(name: string): string {
    const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
    const color = colors[name.length % colors.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="${color}"/><text x="30" y="38" font-family="Arial" font-size="24" font-weight="600" fill="#fff" text-anchor="middle">${initials}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
