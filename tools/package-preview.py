"""Package the dependency-free Firefox/Zen extension with manifest at the ZIP root."""
import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='Output .zip or .xpi file')
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    src = root / 'src'
    output = args.output.resolve()
    if output.suffix.lower() not in ('.zip', '.xpi'):
        parser.error('Output must end with .zip or .xpi')
    if output.is_relative_to(src):
        parser.error('Output must be outside src/')

    files = [root / 'manifest.json', root / 'icon.svg']
    files += sorted(
        file for file in src.rglob('*')
        if file.is_file()
        and not file.is_symlink()
        and not any(part.startswith('.') or part == '__pycache__'
                    for part in file.relative_to(src).parts)
    )
    manifest = json.loads(files[0].read_text(encoding='utf-8'))
    names = {file.relative_to(root).as_posix() for file in files}
    required = {
        'manifest.json', 'icon.svg',
        *manifest['background']['scripts'],
        *manifest['icons'].values(),
        manifest['browser_action']['default_icon'],
        manifest['browser_action']['default_popup'],
        *(file for script in manifest['content_scripts']
          for field in ('js', 'css') for file in script.get(field, [])),
    }
    missing = required - names
    if missing or not all((root / name).is_file() for name in required):
        parser.error('Missing extension files: ' + ', '.join(sorted(
            missing | {name for name in required if not (root / name).is_file()}
        )))

    # Validate a temporary archive before replacing an existing install ZIP.
    with NamedTemporaryFile(dir=output.parent, prefix='.package-preview-', delete=False) as temp:
        temporary = Path(temp.name)
    try:
        with ZipFile(temporary, 'w', ZIP_DEFLATED) as archive:
            for file in files:
                archive.write(file, file.relative_to(root).as_posix())
        with ZipFile(temporary) as archive:
            if (archive.testzip() is not None
                    or set(archive.namelist()) != names
                    or json.loads(archive.read('manifest.json')) != manifest):
                raise RuntimeError('Package validation failed')
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)
    print(output)


if __name__ == '__main__':
    main()
