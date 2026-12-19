"""Get the JPEG that the installed Omarchy theme switcher uses."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path


def thumbnail(theme, destination):
    """Let Omarchy choose the media, then finish the picker's lazy conversion.

    Use a one-theme, private index. Never open the picker, replace a user's
    cache or accidentally publish a thumbnail from their current desktop.
    """
    if not all(shutil.which(name) for name in ("omarchy-theme-switcher", "omarchy-menu-images")):
        raise ValueError("Omarchy’s thumbnail tools are missing. Use --empty for shader output only")
    if destination.suffix != ".jpg":
        raise ValueError("Omarchy's thumbnail format is JPEG")
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp)
        item = home / ".config/omarchy/themes/selection"
        item.parent.mkdir(parents=True)
        item.symlink_to(theme.resolve(), target_is_directory=True)
        cache = home / "cache"
        runtime = home / "run"
        runtime.mkdir(mode=0o700)
        env = os.environ | dict(HOME=tmp, XDG_CACHE_HOME=str(cache), XDG_RUNTIME_DIR=str(runtime),
                                OMARCHY_PATH=str(home / "empty"))
        def rows(*args):
            output = subprocess.check_output(args, env=env, text=True)
            lines = output.strip().splitlines()
            if len(lines) != 1 or len(lines[0].split("\t")) != 2:
                raise ValueError(f"Omarchy did not find one thumbnail for {theme.name}")
            return [Path(value) for value in lines[0].split("\t")]
        media, _ = rows("omarchy-theme-switcher", "--print-rows")
        source, result = rows("omarchy-menu-images", "--print-rows", media.parent)
        if source != media or not result.resolve().is_relative_to(cache) or result.suffix != ".jpg" or not result.is_file():
            raise ValueError(f"Omarchy did not generate a thumbnail for {theme.name}")
        with result.open("rb") as original, destination.open("xb") as new:
            shutil.copyfileobj(original, new)
