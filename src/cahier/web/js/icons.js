// Icons. The Classic style draws its own line icons, in the spirit of SF Symbols, on a 24×24 grid with
// currentColor. The System style uses the symbolic icons of the desktop's own icon theme (Adwaita,
// Yaru, Breeze...), served by Python as cahier://app/__icon/<name>, so the icons match the desktop the app
// runs on; an icon the theme doesn't have falls back to the drawn one.
(function (N) {
  const S = (body, extra = '') =>
    `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

  const P = {
    sidebar: S('<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M9.5 4.5v15"/><path d="M5.6 8h1.6M5.6 10.8h1.6M5.6 13.6h1.6"/>'),
    list: S('<path d="M9 7h11M9 12h11M9 17h11"/><circle cx="4.8" cy="7" r=".9" fill="currentColor"/><circle cx="4.8" cy="12" r=".9" fill="currentColor"/><circle cx="4.8" cy="17" r=".9" fill="currentColor"/>'),
    gallery: S('<rect x="4" y="4" width="6.6" height="6.6" rx="1.6"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.6"/><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.6"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.6"/>'),
    trash: S('<path d="M4.5 6.5h15"/><path d="M9.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.5"/><path d="M6.5 6.5l.9 12.1A2 2 0 0 0 9.4 20.5h5.2a2 2 0 0 0 2-1.9l.9-12.1"/><path d="M10 10v7M14 10v7"/>'),
    compose: S('<path d="M19 13v4.5A2.5 2.5 0 0 1 16.5 20h-10A2.5 2.5 0 0 1 4 17.5v-10A2.5 2.5 0 0 1 6.5 5H11"/><path d="M17.6 3.6a1.9 1.9 0 0 1 2.8 2.8L12 14.8l-3.6.8.8-3.6z"/>'),
    checklist: S('<rect x="3.3" y="4.7" width="4.6" height="4.6" rx="1.1"/><path d="M4.4 7l.9.9 1.5-1.7"/><rect x="3.3" y="14.2" width="4.6" height="4.6" rx="1.1"/><path d="M10.5 7H20M10.5 16.5H20"/>'),
    table: S('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.2 4.5v15M14.8 4.5v15"/>'),
    photo: S('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.6"/><path d="M3.5 17l5-4.6 3.5 3 3-2.6 5.5 4.7"/>'),
    share: S('<path d="M12 3.5v11"/><path d="M8.2 7.2L12 3.5l3.8 3.7"/><path d="M8.5 10.5H7A2.5 2.5 0 0 0 4.5 13v5A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5v-5a2.5 2.5 0 0 0-2.5-2.5h-1.5"/>'),
    lock: S('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>'),
    lockOpen: S('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.8a4 4 0 0 1 7.8-1.2"/>'),
    lockSmall: S('<rect x="5" y="10.5" width="14" height="10" rx="2.2" fill="currentColor" stroke="none"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" stroke-width="2.2"/>'),
    lockLarge: S('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>', 'stroke-width="1"'),
    more: S('<circle cx="12" cy="12" r="8.5"/><circle cx="8" cy="12" r=".7" fill="currentColor"/><circle cx="12" cy="12" r=".7" fill="currentColor"/><circle cx="16" cy="12" r=".7" fill="currentColor"/>'),
    search: S('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
    xCircle: S('<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M9 9l6 6M15 9l-6 6" stroke="var(--x-glyph, #fff)" stroke-width="1.8"/>'),
    chevronLeft: S('<path d="M14.5 5.5L8 12l6.5 6.5"/>'),
    chevronRight: S('<path d="M9.5 5.5L16 12l-6.5 6.5"/>'),
    chevronDown: S('<path d="M5.5 9.5L12 16l6.5-6.5"/>'),
    disclosure: S('<path d="M9.5 6.5L15 12l-5.5 5.5" stroke-width="2"/>'),
    folder: S('<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M3.5 10h17"/>'),
    allNotes: S('<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M7.5 13h9M7.5 16h6"/>'),
    trashSidebar: S('<path d="M4.5 6.5h15"/><path d="M9.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.5"/><path d="M6.5 6.5l.9 12.1A2 2 0 0 0 9.4 20.5h5.2a2 2 0 0 0 2-1.9l.9-12.1"/>'),
    tag: S('<path d="M5 9h15M4 15h15M10 4L8 20M16 4l-2 16"/>'),
    plusCircle: S('<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>'),
    plus: S('<path d="M12 5v14M5 12h14"/>'),
    minus: S('<path d="M5 12h14"/>'),
    pin: S('<path d="M14.5 3.5l6 6-2.4.6-3.6 3.6.4 4-1.6 1.6-3.8-3.8L5 20l4.5-5.5-3.8-3.8L7.3 9l4 .4L15 5.9z" fill="currentColor"/>'),
    pinOutline: S('<path d="M14.5 3.5l6 6-2.4.6-3.6 3.6.4 4-1.6 1.6-3.8-3.8L5 20l4.5-5.5-3.8-3.8L7.3 9l4 .4L15 5.9z"/>'),
    bulleted: S('<path d="M9.5 7h10M9.5 12h10M9.5 17h10"/><circle cx="5" cy="7" r="1.1" fill="currentColor"/><circle cx="5" cy="12" r="1.1" fill="currentColor"/><circle cx="5" cy="17" r="1.1" fill="currentColor"/>'),
    dashed: S('<path d="M9.5 7h10M9.5 12h10M9.5 17h10M4 7h2.5M4 12h2.5M4 17h2.5"/>'),
    numbered: S('<path d="M10 7h10M10 12h10M10 17h10"/><path d="M4.4 5.4l1.2-.7v4" stroke-width="1.3"/><path d="M4.3 11.1a1 1 0 0 1 1.9.4c0 .8-2 1.7-2 2.6h2.1" stroke-width="1.3"/><path d="M4.3 15.6h1.8l-1 1.2a1 1 0 1 1-.9 1.5" stroke-width="1.3"/>'),
    indent: S('<path d="M11 7h9M11 12h9M11 17h9M4 9l3 3-3 3"/>'),
    outdent: S('<path d="M11 7h9M11 12h9M11 17h9M7 9l-3 3 3 3"/>'),
    quote: S('<path d="M5 5v14" stroke-width="2.6"/><rect x="9" y="6" width="11" height="12" rx="1.5" fill="currentColor" stroke="none"/>'),
    textTitle: S('<text x="12" y="17" text-anchor="middle" font-size="15" font-weight="800" fill="currentColor" stroke="none" font-family="sans-serif">T</text>'),
    textHeading: S('<text x="12" y="16.5" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor" stroke="none" font-family="sans-serif">H1</text>'),
    textSub: S('<text x="12" y="16" text-anchor="middle" font-size="10.5" font-weight="700" fill="currentColor" stroke="none" font-family="sans-serif">H2</text>'),
    textBold: S('<text x="12" y="17" text-anchor="middle" font-size="15" font-weight="800" fill="currentColor" stroke="none" font-family="sans-serif">B</text>'),
    textItalic: S('<text x="12" y="17" text-anchor="middle" font-size="15" font-style="italic" font-family="serif" fill="currentColor" stroke="none">I</text>'),
    textUnderline: S('<text x="12" y="16" text-anchor="middle" font-size="15" fill="currentColor" stroke="none" font-family="sans-serif">U</text><path d="M7 20.5h10"/>'),
    textStrike: S('<text x="12" y="17" text-anchor="middle" font-size="15" fill="currentColor" stroke="none" font-family="sans-serif">S</text><path d="M6 11.5h12"/>'),
    textSup: S('<text x="10" y="18" text-anchor="middle" font-size="14" fill="currentColor" stroke="none" font-family="sans-serif">x</text><text x="17.5" y="10" text-anchor="middle" font-size="9" font-weight="700" fill="currentColor" stroke="none" font-family="sans-serif">2</text>'),
    textSubscript: S('<text x="10" y="15" text-anchor="middle" font-size="14" fill="currentColor" stroke="none" font-family="sans-serif">x</text><text x="17.5" y="20.5" text-anchor="middle" font-size="9" font-weight="700" fill="currentColor" stroke="none" font-family="sans-serif">2</text>'),
    formula: S('<path d="M4.5 12.5h2l2.5 6 4-14.5h6.5"/><path d="M13.5 10.5l5 6M18.5 10.5l-5 6"/>'),
    textBody: S('<path d="M5 7h14M5 12h14M5 17h9"/>'),
    textMono: S('<path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/>'),
    computer: S('<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>'),
    cloud: S('<path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.6 10.1 4 4 0 0 0 7 18z"/>'),
    cloudDown: S('<path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.6 10.1 4 4 0 0 0 7 18z"/><path d="M12 10.5v5M9.8 13.6l2.2 2.2 2.2-2.2"/>'),
    cloudUp: S('<path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.6 10.1 4 4 0 0 0 7 18z"/><path d="M12 15.8v-5M9.8 12.7l2.2-2.2 2.2 2.2"/>'),
    sync: S('<path d="M19.5 12a7.5 7.5 0 0 1-13.1 5"/><path d="M4.5 12a7.5 7.5 0 0 1 13.1-5"/><path d="M17.6 3.5V7h-3.5M6.4 20.5V17h3.5"/>'),
    cloudAlert: S('<path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.6 10.1 4 4 0 0 0 7 18z"/><path d="M12 10.5v3M12 15.8v.1"/>'),
    pen: S('<path d="M15.5 4.5l4 4L9 19H5v-4z"/><path d="M13.5 6.5l4 4"/>'),
    calendar: S('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>'),
    gear: S('<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6"/><circle cx="12" cy="12" r="6.3"/>'),
    // Window buttons, for desktops whose buttons the page draws (System style).
    windowClose: S('<path d="M7 7l10 10M17 7L7 17"/>'),
    windowMinimize: S('<path d="M7 16.5h10"/>'),
    windowMaximize: S('<rect x="6.5" y="6.5" width="11" height="11" rx="1.8"/>'),
    // A puzzle piece: plugins.
    puzzle: S('<path d="M5 8.5h3.2a2 2 0 1 1 3.6 0H15v3.3a2 2 0 1 1 0 3.6V19H11.7a2 2 0 1 0-3.6 0H5v-3.4a2 2 0 1 0 0-3.6z"/>'),
    // The command key: the command palette.
    command: S('<path d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9zm0 0h6m-6 0v6m6-6V6.5A2.5 2.5 0 1 1 17.5 9H15zm0 0v6m0 0h-6m6 0v2.5a2.5 2.5 0 1 0 2.5-2.5H15zm-6 0H6.5A2.5 2.5 0 1 0 9 17.5V15z"/>'),
    clock: S('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    link: S('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>'),
    graph: S('<circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="12" cy="13" r="2.4"/><circle cx="7" cy="19" r="2"/><circle cx="18.5" cy="17.5" r="2"/><path d="M7.8 8.3l2.5 3M16.5 7.6l-3.2 3.7M10.6 14.8l-2.3 2.6M14.3 14l2.6 2.3"/>'),
    note: S('<path d="M6.5 3.5h7.5l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-14a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5v5h5M8.5 13h7M8.5 16.5h5"/>'),
    toggle: S('<path d="M5 7l3 3 3-3"/><path d="M13 8.5h7M8 14.5h12M8 18.5h9"/>'),
    callout: S('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M8 9.5v.01M11 9.5h6M8 14v.01M11 14h4"/>'),
    divider: S('<path d="M3.5 12h17"/><path d="M7 7.5h10M7 16.5h10" opacity=".45"/>'),
    shuffle: S('<path d="M4 7h3.5c4.5 0 5.5 10 10 10H20M4 17h3.5c1.8 0 3-1.6 4-3.6M13.4 9.6C14.4 8 15.6 7 17.5 7H20"/><path d="M17.5 4.5L20 7l-2.5 2.5M17.5 14.5L20 17l-2.5 2.5"/>'),
    outline: S('<path d="M5 6.5h14M8 11h11M11 15.5h8M8 20h11"/>'),
    template: S('<rect x="4" y="4" width="16" height="16" rx="2.5" stroke-dasharray="2.6 2.2"/><path d="M8 9h8M8 12.5h8M8 16h5"/>'),
    today: S('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><rect x="10" y="12.5" width="4" height="4" rx=".8" fill="currentColor"/>'),
    paperclip: S('<path d="M18.5 11.5l-6.4 6.4a4.2 4.2 0 0 1-6-6l7-7a2.8 2.8 0 0 1 4 4l-7 7a1.4 1.4 0 0 1-2-2l6.4-6.4"/>'),
    play: S('<path d="M7 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.2 4.5A.8.8 0 0 0 7 5.2z" fill="currentColor" stroke="none"/>'),
    pause: S('<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>'),
    file: S('<path d="M14 3.5H7.5A2 2 0 0 0 5.5 5.5v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5"/>'),
    check: S('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="2"/>'),
    habits: S('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9h17M9 9v10.5"/><path d="M11.8 14.2l1.8 1.8 3.6-4"/>'),
    smartTable: S('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M12 9.5v10"/><path d="M6 14.3l1.3 1.3 2.2-2.6M14.5 14.5h3.5"/>'),
    status: S('<rect x="3.5" y="8" width="17" height="8" rx="4"/><circle cx="7.8" cy="12" r="1.1" fill="currentColor" stroke="none"/>'),
    number: S('<path d="M9.5 4.5l-2 15M16.5 4.5l-2 15M4.5 9.5h15.5M4 14.5h15.5"/>'),
    progress: S('<rect x="3.5" y="9.5" width="17" height="5" rx="2.5"/><path d="M6 12h6.5" stroke-width="2.6"/>'),
    grip: S('<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>'),
    rowAbove: S('<rect x="4" y="11" width="16" height="9" rx="2"/><path d="M12 3v6M9 6h6"/>'),
    rowBelow: S('<rect x="4" y="4" width="16" height="9" rx="2"/><path d="M12 15v6M9 18h6"/>'),
    colLeft: S('<rect x="11" y="4" width="9" height="16" rx="2"/><path d="M3 12h6M6 9v6"/>'),
    colRight: S('<rect x="4" y="4" width="9" height="16" rx="2"/><path d="M15 12h6M18 9v6"/>'),
    rowDelete: S('<rect x="4" y="8" width="16" height="8" rx="2"/><path d="M9 12h6"/>'),
    colDelete: S('<rect x="8" y="4" width="8" height="16" rx="2"/><path d="M12 9v6" transform="rotate(90 12 12)"/>'),
    undo: S('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    eraser: S('<path d="M8.5 20.5h11"/><path d="M4.4 14.6l9.2-9.2a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8l-8.2 8.2a2 2 0 0 1-1.4.6H8.3a2 2 0 0 1-1.4-.6l-2.5-2.5a1.8 1.8 0 0 1 0-2.5z"/><path d="M9.5 9.5l5 5"/>'),
    marker: S('<path d="M9 15l-3 6h6l1-3"/><path d="M9 15l7.5-11 4 2.7-6.4 11.5z"/>'),
    // The app's icon (data/icons): an exercise book, in both styles.
    notesApp: '<svg viewBox="0 0 128 128" aria-hidden="true"><defs><linearGradient id="nac" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a90e2"/><stop offset="1" stop-color="#3a7bd0"/></linearGradient></defs><rect x="22" y="14" width="88" height="104" rx="10" fill="#1f4f94"/><rect x="22" y="12" width="88" height="100" rx="10" fill="#deddda"/><rect x="22" y="12" width="85" height="98" rx="9" fill="#f6f5f4"/><rect x="18" y="10" width="86" height="98" rx="9" fill="url(#nac)"/><rect x="18" y="10" width="14" height="98" rx="7" fill="#2f69b8"/><path d="M25 22v6M25 40v6M25 58v6M25 76v6M25 94v6" stroke="#9ec3f0" stroke-width="2.4" stroke-linecap="round"/><rect x="42" y="30" width="50" height="34" rx="5" fill="#fff"/><path d="M50 42h34M50 52h24" stroke="#3a7bd0" stroke-width="3.4" stroke-linecap="round"/></svg>',
  };

  // Each app icon's names in freedesktop / GNOME icon themes, the first one found wins. Icons not
  // listed (text styles, table tools, the app's own pictures) are drawn in every style.
  const SYSTEM = {
    sidebar: ['sidebar-show-symbolic'], list: ['view-list-symbolic'], gallery: ['view-grid-symbolic'],
    trash: ['user-trash-symbolic'], trashSidebar: ['user-trash-symbolic'],
    compose: ['document-new-symbolic', 'document-edit-symbolic'], checklist: ['checkbox-checked-symbolic'],
    table: ['table-symbolic', 'x-office-spreadsheet-symbolic'], photo: ['image-x-generic-symbolic', 'insert-image-symbolic'],
    share: ['send-to-symbolic', 'document-send-symbolic'], lock: ['changes-prevent-symbolic'],
    lockOpen: ['changes-allow-symbolic'], lockSmall: ['changes-prevent-symbolic'], lockLarge: ['changes-prevent-symbolic'],
    more: ['open-menu-symbolic', 'view-more-symbolic'], search: ['system-search-symbolic', 'edit-find-symbolic'],
    xCircle: ['edit-clear-symbolic'], chevronLeft: ['go-previous-symbolic'], chevronRight: ['go-next-symbolic'],
    chevronDown: ['pan-down-symbolic'], disclosure: ['pan-end-symbolic'], folder: ['folder-symbolic'],
    allNotes: ['x-office-document-symbolic', 'text-x-generic-symbolic'], tag: ['tag-symbolic', 'bookmark-new-symbolic'],
    plusCircle: ['list-add-symbolic'], plus: ['list-add-symbolic'], minus: ['list-remove-symbolic'],
    pin: ['view-pin-symbolic', 'pin-symbolic'], pinOutline: ['view-pin-symbolic', 'pin-symbolic'],
    bulleted: ['view-list-bullet-symbolic'], numbered: ['view-list-ordered-symbolic'],
    indent: ['format-indent-more-symbolic'], outdent: ['format-indent-less-symbolic'],
    textBold: ['format-text-bold-symbolic'], textItalic: ['format-text-italic-symbolic'],
    textUnderline: ['format-text-underline-symbolic'], textStrike: ['format-text-strikethrough-symbolic'],
    computer: ['computer-symbolic'], cloud: ['weather-overcast-symbolic'], sync: ['emblem-synchronizing-symbolic', 'view-refresh-symbolic'],
    pen: ['document-edit-symbolic'], calendar: ['x-office-calendar-symbolic'], gear: ['preferences-system-symbolic', 'emblem-system-symbolic'],
    puzzle: ['application-x-addon-symbolic'], clock: ['preferences-system-time-symbolic', 'alarm-symbolic'],
    link: ['insert-link-symbolic'], graph: ['network-workgroup-symbolic'], note: ['text-x-generic-symbolic'],
    toggle: ['pan-down-symbolic'], callout: ['dialog-information-symbolic'], divider: ['view-continuous-symbolic'],
    shuffle: ['media-playlist-shuffle-symbolic'], outline: ['view-list-symbolic'], template: ['document-new-symbolic'],
    today: ['x-office-calendar-symbolic'],
    paperclip: ['mail-attachment-symbolic'], play: ['media-playback-start-symbolic'], pause: ['media-playback-pause-symbolic'],
    file: ['text-x-generic-symbolic'], check: ['object-select-symbolic'], undo: ['edit-undo-symbolic'],
    windowClose: ['window-close-symbolic'], windowMinimize: ['window-minimize-symbolic'], windowMaximize: ['window-maximize-symbolic'],
  };
  let style = 'classic';
  let themed = {};  // app icon name -> the theme's icon name, in the System style

  // style: 'system' or 'classic'. Asks Python which of the theme's icons exist, then redraws.
  N.setIconStyle = async function (next) {
    style = next;
    themed = {};
    if (style === 'system') {
      const wanted = Array.from(new Set(Object.values(SYSTEM).flat()));
      const have = new Set(await N.call('themeIcons', wanted));
      for (const [name, options] of Object.entries(SYSTEM)) {
        const hit = options.find((o) => have.has(o));
        if (hit) themed[name] = hit;
      }
    }
    N.renderIcons(document, true);
  };

  N.icon = (name) => {
    const t = themed[name];
    if (t) return `<span class="icon sym" style="--sym: url('cahier://app/__icon/${t}')" aria-hidden="true"></span>`;
    return P[name] || '';
  };

  N.renderIcons = function (root = document, force = false) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      if (!force && el.dataset.iconDone === el.dataset.icon) return;
      const keep = Array.from(el.childNodes).filter((n) => !(n.nodeType === 1 && n.classList.contains('icon')));
      el.innerHTML = N.icon(el.dataset.icon);
      keep.forEach((n) => el.appendChild(n));
      el.dataset.iconDone = el.dataset.icon;
    });
  };
})(window.N = window.N || {});
