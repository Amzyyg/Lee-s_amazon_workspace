from pathlib import Path

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

import auth
import catalog
import db
import orders

FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
FLOWCHART_HTML = Path(__file__).resolve().parent / "flowchart.html"

app = FastAPI()

db.init_db()

app.include_router(auth.router)
app.include_router(catalog.router)
app.include_router(orders.router)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "输入无效"})


@app.get("/api/flowchart", dependencies=[Depends(auth.require_access)])
def get_flowchart() -> Response:
    return Response(
        content=FLOWCHART_HTML.read_bytes(),
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": "private, no-cache"},
    )


app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True, check_dir=False), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=6985)
