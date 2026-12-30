"""Extract the 11 Car Design Studio GLB models from the Drive archive ZIPs into game/public/models/cars.
Car models are excluded from git (see .gitignore); run this script to restore them."""
import zipfile, glob, os, re, shutil
SRC = os.path.join(os.path.dirname(__file__), '..', 'google_drive')
DST = os.path.join(os.path.dirname(__file__), '..', 'game', 'public', 'models', 'cars')
os.makedirs(DST, exist_ok=True)
for z in sorted(glob.glob(os.path.join(SRC, '*-Archive.zip'))):
    with zipfile.ZipFile(z) as zf:
        glbs = [i for i in zf.infolist() if i.filename.lower().endswith('.glb')]
        if not glbs:
            print('no glb in', z); continue
        best = max(glbs, key=lambda i: i.file_size)
        car_id = re.sub(r'-Archive\.zip$', '', os.path.basename(z)).lower()
        out = os.path.join(DST, car_id + '.glb')
        with zf.open(best) as s, open(out, 'wb') as d:
            shutil.copyfileobj(s, d)
        print(car_id, best.filename, best.file_size)
