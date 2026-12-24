import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Query, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .receiver import Receiver
from .room import Room, seed_demo


@asynccontextmanager
async def lifespan(app):
    mode = os.getenv("LAGOON_MODE", "demo")
    shared = os.getenv("LAGOON_PUBLISH_CHAT", "0")
    if mode not in ("demo", "serial") or shared not in ("0", "1"):
        raise ValueError("Invalid Lagoon mode or sharing setting")
    room = app.state.room = Room(mode, shared == "1")
    reader = None
    if mode == "demo":
        seed_demo(room)
    else:
        device = os.getenv("LAGOON_DEVICE", "").strip()
        if not device or "://" in device:
            raise ValueError("Serial mode needs an explicit local LAGOON_DEVICE")
        reader = Receiver(room, device)
        reader.start()
    try:
        yield
    finally:
        if reader:
            reader.stop()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def boundary(request: Request, call_next):
    if request.method not in ("GET", "HEAD"):
        response = JSONResponse({"detail": "Read only"}, status_code=405, headers={"Allow": "GET, HEAD"})
    else:
        response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                                                   "img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.api_route("/api/page/state", methods=["GET", "HEAD"])
async def state(request: Request):
    return request.app.state.room.snapshot()


@app.api_route("/api/health", methods=["GET", "HEAD"])
async def health(request: Request):
    s = request.app.state.room.snapshot()
    return {k: s[k] for k in ("mode", "serial", "chat_shared", "last_event")}


@app.api_route("/api/room/messages", methods=["GET", "HEAD"])
async def messages(request: Request, limit: int = Query(50, ge=1, le=100)):
    return {"messages": request.app.state.room.snapshot()["messages"][:limit]}


@app.api_route("/api/packets", methods=["GET", "HEAD"])
async def packets(request: Request, limit: int = Query(50, ge=1, le=120)):
    return {"packets": request.app.state.room.snapshot()["packets"][:limit]}


@app.api_route("/api/nodes", methods=["GET", "HEAD"])
async def nodes(request: Request):
    return {"nodes": request.app.state.room.snapshot()["nodes"]}


app.mount("/", StaticFiles(directory=Path(__file__).resolve().parents[1]/"static", html=True), name="interface")
