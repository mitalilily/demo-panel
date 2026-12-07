"""Install the official Puppeteer-pinned Chrome in this project's private cache."""
import pathlib,sys,urllib.request,zipfile,os
version=sys.argv[1]
if not all(part.isdigit() for part in version.split(".")):raise ValueError("Invalid Chrome version")
base=pathlib.Path("/opt/demo-panel/.cache/puppeteer/chrome")
base.mkdir(parents=True,exist_ok=True)
archive=base/("chrome-"+version+".zip")
target=base/("linux-"+version)
urllib.request.urlretrieve("https://storage.googleapis.com/chrome-for-testing-public/"+version+"/linux64/chrome-linux64.zip",archive)
target.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(archive) as z:
    for entry in z.infolist():
        dest=(target/entry.filename).resolve()
        if not dest.is_relative_to(target.resolve()):raise ValueError("Invalid archive path")
        z.extract(entry,target)
        mode=entry.external_attr>>16
        if mode:dest.chmod(mode)
archive.unlink()
print("Installed official Chrome "+version+" into Demo Panel's private cache.")
