"""Web endpoints, one module per function."""

from transcriber.routes import ai, folders, media, pages, transcribe, transcripts, translation

ROUTERS = [module.router for module in (pages, transcribe, transcripts, ai, translation, folders, media)]
