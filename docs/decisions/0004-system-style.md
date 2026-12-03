# 0004: The default look follows the desktop

**Situation.** The app imitated macOS: traffic-light buttons, Apple's colours and drawn icons in the
style of Apple's symbols. On a Linux desktop that looks foreign, and a distribution can't ship an imitation
of another company's look as its default.

**Decision.** The default **System** style follows the desktop: its window buttons and their side (GTK's
decoration layout), its font, accent colour, high contrast setting and the symbolic icons of its icon
theme (`look.py`). Colours follow libadwaita's palette. The original look was kept as **Classic** for a
while and is removed before the first release.

**Consequences.** Icons follow the look: a new icon is mapped to the theme's symbolic name and drawn as a
fallback. Every rule in `notes.css` is shared; styles differ only in their variables.
