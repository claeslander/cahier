project('cahier',
  version: '0.3.1',
  license: 'MIT',
  meson_version: '>= 1.0.0',
)

app_id = 'io.github.claeslander.Cahier'
pkgdatadir = get_option('prefix') / get_option('datadir') / meson.project_name()

python = import('python').find_installation('python3')

# The Python package and the page, in /usr/share/cahier (architecture-independent).
install_subdir('src/cahier',
  install_dir: pkgdatadir,
  exclude_directories: get_option('bundled_dictionaries') ? ['__pycache__', 'api/__pycache__', 'plugins/__pycache__', 'store/__pycache__'] : ['__pycache__', 'api/__pycache__', 'plugins/__pycache__', 'store/__pycache__', 'dictionaries'],
)

# The first-party plugins (importers), in /usr/share/cahier/plugins: off until turned on in Settings.
install_subdir('plugins', install_dir: pkgdatadir)

# The launcher, pointed at where the package is installed.
launcher = configure_file(
  input: 'bin/cahier',
  output: 'cahier',
  configuration: {'PKGDATADIR': pkgdatadir},
)
install_data(launcher, install_dir: get_option('bindir'), install_mode: 'rwxr-xr-x')

install_data('data' / app_id + '.desktop', install_dir: get_option('datadir') / 'applications')
install_data('data' / app_id + '.metainfo.xml', install_dir: get_option('datadir') / 'metainfo')
install_data('data/icons' / app_id + '.svg', install_dir: get_option('datadir') / 'icons/hicolor/scalable/apps')

# ------------------------------------------------------------------ tests

desktop_file_validate = find_program('desktop-file-validate', required: false)
if desktop_file_validate.found()
  test('desktop file', desktop_file_validate, args: [meson.project_source_root() / 'data' / app_id + '.desktop'])
endif
appstreamcli = find_program('appstreamcli', required: false)
if appstreamcli.found()
  test('appstream', appstreamcli, args: ['validate', '--no-net', '--explain', meson.project_source_root() / 'data' / app_id + '.metainfo.xml'])
endif
test('unit tests', python,
  args: ['-m', 'unittest', 'discover', '-s', meson.project_source_root() / 'tests'],
  workdir: meson.project_source_root(),
  timeout: 300,
)
