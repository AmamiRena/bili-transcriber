"""Create, rename and delete folders, and move transcripts between them."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from transcriber.config import FOLDERS_PATH
from transcriber.storage import clean_folder_name, find_folder, folders_lock, load_folders, load_record, write_json

router = APIRouter()


class FolderRequest(BaseModel):
    name: str


class MoveRequest(BaseModel):
    folder_id: str | None = None  # None: unfiled


@router.post("/api/folders")
def create_folder(req: FolderRequest) -> dict[str, str]:
    with folders_lock:
        data = load_folders()
        folder = {"id": uuid.uuid4().hex[:12], "name": clean_folder_name(req.name, data["folders"])}
        data["folders"].append(folder)
        write_json(FOLDERS_PATH, data)
    return folder


@router.patch("/api/folders/{folder_id}")
def rename_folder(folder_id: str, req: FolderRequest) -> dict[str, str]:
    with folders_lock:
        data = load_folders()
        folder = find_folder(data, folder_id)
        folder["name"] = clean_folder_name(req.name, data["folders"], own_id=folder_id)
        write_json(FOLDERS_PATH, data)
    return folder


@router.delete("/api/folders/{folder_id}")
def delete_folder(folder_id: str) -> dict[str, Any]:
    """Delete the folder only; its transcripts and audio become unfiled."""
    with folders_lock:
        data = load_folders()
        data["folders"].remove(find_folder(data, folder_id))
        data["assignments"] = {k: f for k, f in data["assignments"].items() if f != folder_id}
        write_json(FOLDERS_PATH, data)
    return {"id": folder_id, "deleted": True}


@router.put("/api/transcripts/{key}/folder")
def move_transcript(key: str, req: MoveRequest) -> dict[str, Any]:
    load_record(key)  # 404 for unknown transcripts
    with folders_lock:
        data = load_folders()
        if req.folder_id is None:
            data["assignments"].pop(key, None)
        else:
            find_folder(data, req.folder_id)
            data["assignments"][key] = req.folder_id
        write_json(FOLDERS_PATH, data)
    return {"key": key, "folder_id": req.folder_id}
