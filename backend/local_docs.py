"""Interactive, local-only OpenAPI documentation, including all browser assets."""
from pathlib import Path

from fastapi import FastAPI
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.staticfiles import StaticFiles


def install_docs(app: FastAPI) -> None:
    assets = Path(__file__).resolve().parents[1] / "frontend" / "dist" / "docs-assets"
    # The schema is exported before Vite builds the assets.
    app.mount("/docs-assets", StaticFiles(directory=assets, check_dir=False), name="docs-assets")

    @app.get("/docs", include_in_schema=False)
    def docs():
        return get_swagger_ui_html(
            openapi_url=app.openapi_url,
            title="FiscalFreak API",
            swagger_js_url="/docs-assets/swagger-ui-bundle.js",
            swagger_css_url="/docs-assets/swagger-ui.css",
            swagger_favicon_url="/assets/fiscalfreak.png",
            swagger_ui_parameters={"validatorUrl": None},
        )
