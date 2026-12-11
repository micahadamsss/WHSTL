# WHSTL won’t start — quick fix

The newest UI (Home screen, Tagging Dashboard, etc.) lives under **`_profile_integration/app/`**.  
If `python3 main.py` still loads an old copy under **`app/`**, you often get:

- `ModuleNotFoundError: No module named 'app.ui.pages.home_page'`
- `ImportError` from `app/ui/pages/__init__.py` (old `SessionSetupPage` import)

Use **`python3 run_whstl.py`** so staging wins over old `app/` files.

## Option A — Run from staging (fastest)

In **Terminal** (not only inside Cursor):

```bash
cd ~/Desktop/WHSTL
source .venv/bin/activate   # if you use the venv
python3 run_whstl.py
```

## Option B — Copy staging into `app/`

```bash
cd ~/Desktop/WHSTL
python3 sync_app_from_staging.py
python3 main.py
```

Or:

```bash
python3 integrate_profile_patch.py
python3 main.py
```

## If it still fails

Paste the **full traceback** (from `Traceback` through the last line) into chat.

Common extra fix:

```bash
pip install customtkinter opencv-python Pillow
```
