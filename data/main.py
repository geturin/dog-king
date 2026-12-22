import json
import math
import os
from datetime import UTC, datetime
from secrets import SystemRandom

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from dog_api import install_dogking

app = FastAPI()
db_manager = install_dogking(app)
simulation = SystemRandom()

origins = [
    "https://www.kero.zone",
    "http://localhost:3000",
    "https://dogking.kero.zone",
    "https://tool.kero.zone",
]  # 允许此来源

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class Item(BaseModel):
    name: str
    description: str = None
    price: float
    tax: float = None
    array: list[int] = []


class Item_name(BaseModel):
    name: str
    array: list[int] = []


@app.post("/items/", response_model=Item_name)
def create_item(item: Item):
    item_dict = item.model_dump()
    if item.tax:
        price_with_tax = item.price + item.tax
        item_dict.update({"price_with_tax": price_with_tax})
    return item_dict


class question(BaseModel):
    array: list[list[float]] = []


class answer(BaseModel):
    message: str | None = None
    array: list[list[float]] = []


@app.post("/slove/", response_model=answer)
def solve_equation(item: question):
    response = answer()
    if (
        not item.array
        or len(item.array[0]) < 2
        or any(len(row) != len(item.array[0]) for row in item.array)
    ):
        return answer(message="failed")
    q_list = item.array
    q_array = np.array(q_list)

    x_array = q_array[:, :-1]
    a_array = q_array[:, -1:]

    try:
        x, *_ = np.linalg.lstsq(x_array, a_array, rcond=None)
        if not np.isfinite(x).all():
            return answer(message="failed")
        response.array = x.tolist()
        response.message = "succee"
    except (np.linalg.LinAlgError, ValueError):
        response.message = "failed"

    return response


class TodoItem(BaseModel):
    id: int
    title: str
    completed: bool
    deadline: str | None = None


class TodoList(BaseModel):
    items: list[TodoItem]


@app.post("/todos/input")
def save_todos(todos: TodoList):
    with open("todo.json", "w") as f:
        json.dump(todos.model_dump(), f)
    return {"message": "Todos saved successfully!"}


@app.get("/todos/output", response_model=TodoList)
def get_todos():
    if not os.path.exists("todo.json"):
        return TodoList(items=[])
    with open("todo.json") as f:
        data = json.load(f)
    return TodoList(**data)


TEXT_JSON_PATH = os.getenv("TEXT_JSON_PATH", "/home/ubuntu/elsedocker/data/www/dist/texts.json")


@app.post("/write-text-json")
def write_text_json(payload: dict):
    """
    将请求体 JSON 原样写入指定文件：
    /home/ubuntu/elsedocker/data/www/dist/texts.json
    """
    try:
        # 确保目录存在
        os.makedirs(os.path.dirname(TEXT_JSON_PATH) or ".", exist_ok=True)

        # 写入（UTF-8，保留中文，格式化缩进）
        with open(TEXT_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)

        return {"message": "ok", "path": TEXT_JSON_PATH}
    except (ValueError, OSError) as e:
        raise HTTPException(status_code=500, detail=f"write failed: {e}") from e


@app.get("/read-text-json")
def read_text_json():
    """
    读取 /home/ubuntu/elsedocker/data/www/dist/texts.json
    并返回 JSON 内容
    """
    try:
        if not os.path.exists(TEXT_JSON_PATH):
            raise HTTPException(status_code=404, detail="file not found")

        with open(TEXT_JSON_PATH, encoding="utf-8") as f:
            data = json.load(f)

        return data

    except HTTPException:
        raise
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=500, detail="invalid json format") from e

    except (ValueError, OSError) as e:
        raise HTTPException(status_code=500, detail=f"read failed: {e}") from e


@app.get("/rotation")
def get_monitoring_data(mode: str):
    try:
        target_angle = float(mode)  # 尝试将输入转换为浮点数
        if not math.isfinite(target_angle) or target_angle < 0 or target_angle > 360:
            raise ValueError
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail="Invalid input. Please provide a number between 0 and 360.",
        ) from exc

    rotation_duration = 60  # 总周期 60 秒
    acceleration_phase = 50  # 旋转阶段持续 50 秒
    rotation_speed = target_angle / acceleration_phase  # 每秒旋转角度
    arc_per_degree = 146.922 / 360  # 每度对应的弧长

    # 获取当前时间并计算已经经过的秒数
    now = datetime.now(UTC)
    elapsed_seconds = now.second % rotation_duration

    if elapsed_seconds < acceleration_phase:
        current_angle = min(elapsed_seconds * rotation_speed, target_angle)
    else:
        current_angle = target_angle  # 维持阶段

    remaining_angle = target_angle - current_angle

    # 计算弧长
    current_arc_length = round(current_angle * arc_per_degree, 1)
    remaining_arc_length = round(remaining_angle * arc_per_degree, 1)

    # 其他模拟参数动态变化
    force = simulation.randint(600, 650)  # 力值 600-650 之间浮动
    speed = round(rotation_speed + simulation.uniform(-0.5, 0.5), 2)  # 速度微调
    rate = round(speed / 3 + simulation.uniform(-0.1, 0.1), 2)  # 设定比率浮动
    target_length = round(8.0 + simulation.uniform(0, 0.8), 2)  # 目标长度变化
    current_length = round(current_arc_length / 10 + simulation.uniform(-0.2, 0.2), 1)  # 当前长度
    progress = round((current_angle / target_angle) * 100) if target_angle else 100  # 进度百分比

    height = round(simulation.uniform(-0.05, 0.05), 2)  # 高度变化
    pitch_angle = round(simulation.uniform(-0.05, 0.05), 2)  # 俯仰角
    roll_angle = round(simulation.uniform(-0.2, 0.2), 2)  # 横滚角

    response = {
        "pierNumber": mode,
        "force": force,
        "speed": speed,
        "rate": rate,
        "targetLength": target_length,
        "currentLength": current_length,
        "progress": progress,
        "currentAngle": round(current_angle, 2),
        "remainingAngle": round(remaining_angle, 2),
        "currentArcLength": current_arc_length,
        "remainingArcLength": remaining_arc_length,
        "height": height,
        "pitchAngle": pitch_angle,
        "rollAngle": roll_angle,
    }

    return response
