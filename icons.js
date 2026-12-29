// One small stroke set shared by the navigation, journal, and movie controls.
const paths = {
  folder: '<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  cinema: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M1 11 0 6.5q-.5-2 1.8-2.5L19.5.4Q22-.2 22.4 2l.8 3.8-22 4.6H23v9.2a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3zM4.2 3.5 8 7.6l2.8-.6-3.9-4.1zm7-1.5 3.9 4.1 2.8-.6-3.9-4.1zm-1.8 11.3v6.4q0 .6.6.3l5.7-3.1q.7-.4 0-.8L10 13q-.6-.3-.6.3Z"/>',
  compass: '<circle cx="12" cy="12" r="9.5"/><path d="m16.2 7.8-2.6 5.8-5.8 2.6 2.6-5.8z"/>',
  bookmark: '<path d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4.5L5 21z"/>',
  heart: '<path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.4a5.5 5.5 0 0 0 0-7.8Z"/>',
  watched: '<circle cx="12" cy="12" r="9.5"/><path d="m8 12 2.8 2.8L16.5 9"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  journal: '<path d="M12 5.5Q8 2.8 2 4v15q6-1.2 10 1.5 4-2.7 10-1.5V4q-6-1.2-10 1.5v15"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  settings: '<path d="m9.5 4 .6-2h3.8l.6 2 2 .9 2-.9 2.6 2.7-.9 2 .8 1.9 2 .7v3.6l-2 .7-.8 1.9.9 2-2.6 2.6-2-.9-2 .8-.6 2h-3.8l-.6-2-2-.8-2 .9-2.6-2.6.9-2-.8-1.9-2-.7v-3.6l2-.7.8-1.9-.9-2L5.5 4l2 .9z" transform="translate(1.2 .3) scale(.9)"/><circle cx="12" cy="12" r="3.4"/>',
  sparkle: '<path d="M10.3 3.2C9 10.4 8.3 11.4 1.5 13c6.8 1.4 7.5 2.6 8.8 9.5 1.4-7 2-8.1 8.6-9.5-6.6-1.6-7.2-2.6-8.6-9.8Z"/><path d="M19 1v7m-3.5-3.5h7"/>',
  star: '<path d="m12 2 3 6.4 7 1-5 4.9 1.2 7L12 18l-6.2 3.3L7 14.3 2 9.4l7-1z"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5M12 7.5v.1"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  sort: '<path d="M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4"/>',
  filter: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.2"/><circle cx="15" cy="17" r="2.2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14q4 5 8 0M9 9.5v.4m6-.4v.4"/>',
  sun: '<circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M20 4l-1.5 1.5m-13 13L4 20"/>',
  bolt: '<path d="M13.5 2 3.8 13.5H11L10.5 22l9.7-11.5H13z"/>',
  drop: '<path d="M12 2c-2 4-7 8-7 12.5a7 7 0 0 0 14 0C19 10 14 6 12 2ZM9 14.5q0 2 2.3 3"/>',
  orbit: '<circle cx="12" cy="12" r="7.5"/><ellipse cx="12" cy="12" rx="12" ry="3.7" transform="rotate(-32 12 12)"/>',
  laugh: '<circle cx="12" cy="12" r="9.5"/><path d="M7 10q1.5-3 3 0m4 0q1.5-3 3 0M7.8 13h8.4a4.2 4.2 0 1 1-8.4 0Z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 5v5m4-5v5"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><circle cx="6" cy="12" r="3"/><path d="m9 10.5 6-4m-6 7 6 4"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M4 16v5h16v-5"/>',
  moon: '<path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/>',
  system: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 17v4m-4 0h8"/>'
};

export function icon(name, filled = false) {
  return `<svg class="icon icon-${name}" aria-hidden="true" viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
