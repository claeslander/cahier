"""Bridge methods for the window itself: buttons, drag regions, printing, quitting."""

from gi.repository import GLib


class WindowApi:
    # --------------------------------------------------------------- places

    def placeChanged(self, place, places):
        """The page shows another place; places is their order in the switch (for Ctrl+Left/Right/Tab)."""
        self.win.place = str(place)
        self.win.places = [str(p) for p in places]

    # ----------------------------------------------------------------- look

    def themeIcons(self, names):
        """Which of these symbolic icons the desktop's icon theme has (the System style uses them)."""
        from ..look import theme_icons
        return theme_icons(names or [])

    # --------------------------------------------------------------- window

    def windowControl(self, action):
        if action == "close":
            self.win.close()
        elif action == "minimize":
            self.win.iconify()
        elif action == "maximize":
            self.win.toggle_maximize()
        elif action == "fullscreen":
            self.win.toggle_fullscreen()

    def reloadBehindPicture(self):
        """Reload the page (a plugin with page code was turned on or off) behind a still picture of the window."""
        self.win.reload_behind_picture()

    def releasePicture(self):
        """The reloaded page is drawn: the picture fades away."""
        self.win.release_picture()

    def setDragRegions(self, regions):
        self.win.drag_regions = regions

    def print(self):
        self.win.print_page()

    def quitApp(self):
        self.win.quit_app()

    def setBackground(self, enabled):
        """Background mode: closing hides the window, and the app starts hidden at login."""
        self.store.set_setting("background", bool(enabled))
        from ..app import set_autostart
        set_autostart(bool(enabled))

    def quitReady(self):
        GLib.idle_add(self.win.finish_close)

    def holdQuit(self):
        """The page has unsaved edits and asks the user first: don't close on the fallback timer."""
        self.win.hold_close()
