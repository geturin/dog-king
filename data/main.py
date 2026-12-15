from fastapi import FastAPI,Body, HTTPException
from enum import Enum
from pydantic import BaseModel
from typing import List, Optional
import numpy as np
from sympy import symbols, Eq, linsolve
import json
from fastapi.middleware.cors import CORSMiddleware
import plyvel
from datetime import datetime
import pytz
import sqlite3
import requests
from bs4 import BeautifulSoup
import re
from DBManager import DBManager
import random
import os


app = FastAPI()
db_dog_score = plyvel.DB("./db/dog_king_score", create_if_missing=True)
db_dog_day_score = plyvel.DB("./db/dog_king_day_score", create_if_missing=True)
db_manager = DBManager("./dogkingSQLite.db")

DB_PATH = "./data/dogking.db"

beijing_tz = pytz.timezone("Asia/Shanghai")

origins = [
    "https://www.kero.zone",
    "http://localhost:3000",
    "https://www.kero.zone/",
    "https://www.kero.zone/todo",
    "https://dogking.kero.zone",
    "https://tool.kero.zone",
    "null",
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
    array: List[int] = []


class Item_name(BaseModel):
    name: str
    array: List[int] = []


@app.post("/items/", response_model=Item_name)
async def create_item(item: Item):
    item_dict = item.dict()
    if item.tax:
        price_with_tax = item.price + item.tax
        item_dict.update({"price_with_tax": price_with_tax})
    return item_dict


class question(BaseModel):
    array: List[List[float]] = []


class answer(BaseModel):
    message: str = None
    array: List[float] = []


@app.post("/slove/", response_model=answer)
async def create_item(item: question):
    response = answer()
    q_list = item.array
    q_array = np.array(q_list)

    x_array = q_array[:, :-1]
    a_array = q_array[:, -1:]

    try:
        x, residuals, rank, s = np.linalg.lstsq(x_array, a_array, rcond=None)
        response.array = x.astype(np.float16).tolist()
        response.message = "succee"
    except:
        response.message = "failed"

    return response


class TodoItem(BaseModel):
    id: int
    title: str
    completed: bool
    deadline: Optional[str] = None


class TodoList(BaseModel):
    items: List[TodoItem]


@app.post("/todos/input")
async def save_todos(todos: TodoList):
    with open("todo.json", "w") as f:
        json.dump(todos.dict(), f)
    return {"message": "Todos saved successfully!"}


@app.get("/todos/output", response_model=TodoList)
async def get_todos():
    with open("todo.json", "r") as f:
        data = json.load(f)
    return TodoList(**data)


# dog_king


class Item(BaseModel):
    key: str
    value: str


@app.get("/dogking/getAllItems")
async def get_all_items():
    return db_manager.fetch_items()


# @app.get("/dogking/scorelist")
# async def get_score_list():
#     return db_dog_score


@app.get("/dogking/scorelist")
async def get_score_list():
    scores = db_manager.fetch_all_scores()
    return scores


@app.get("/dogking/getuUserScoreGroupByDate")
async def get_user_score_group_by_date(uid):
    return db_manager.fetch_user_scores_group_by_date(uid)


@app.get("/dogking/login")
async def login(name, psw):
    return db_manager.user_login(name, psw)


@app.get("/dogking/register")
async def register(name, psw):
    return db_manager.create_user(name, psw)


@app.get("/dogking/allusername")
async def register():
    return db_manager.fetch_all_user_name()


@app.get("/dogking/alluserscores")
async def register():
    return db_manager.fetch_all_user_scores()


@app.get("/dogking/getadtimes")
async def register():
    return db_manager.fetch_all_adtime()


# 定义POST接口
# @app.post("/dogking/scoreUpdate/")
# async def update_scroe_list(item: Item):
#     # 分割字符串，转换为集合去除重复，然后再组合成字符串
#     unique_values = set(item.value.split(","))

#     # 从unique_values分类并提取数字进行排序，处理空字符串情况
#     ls_values = sorted(
#         [v for v in unique_values if "ls" in v],
#         key=lambda x: int("".join(filter(str.isdigit, x)) or 0),
#     )
#     m_values = sorted(
#         [v for v in unique_values if "m" in v],
#         key=lambda x: int("".join(filter(str.isdigit, x)) or 0),
#     )
#     other_values = sorted([v for v in unique_values if "ls" not in v and "m" not in v])

#     # 合并列表，ls优先，然后是m，最后是其他
#     last_values = ",".join(ls_values + m_values + other_values)

#     # 将数据存储到LevelDB
#     db_dog_score.put(item.key.encode(), last_values.encode())
#     return db_dog_score


@app.post("/dogking/scoreUpdate/")
async def update_score_list(item: Item):
    try:
        # 分割字符串，去重
        unique_values = set(item.value.split(","))

        # 分类和排序
        ls_values = sorted(
            [v for v in unique_values if v.startswith("ls")],
            key=lambda x: int("".join(filter(str.isdigit, x)) or 0),
        )
        m_values = sorted(
            [v for v in unique_values if v.startswith("m")],
            key=lambda x: int("".join(filter(str.isdigit, x)) or 0),
        )
        other_values = sorted(
            [v for v in unique_values if not (v.startswith("ls") or v.startswith("m"))]
        )

        # 合并列表
        last_values = ls_values + m_values + other_values

        # 将键值存储到数据库
        new_score = int(item.key)
        db_manager.update_scores(last_values, new_score)

        # 返回拼接后的字符串
        return db_manager.fetch_all_scores()

    except Exception as e:
        print(f"Error occurred: {e}")
        return {"error": str(e)}


# 定义POST接口
@app.post("/dogking/updateItem/")
async def update_Items():
    db_manager.update_data()
    return "success"


class userScore(BaseModel):
    uid: str
    date: str
    value: str


# 定义POST接口
@app.post("/dogking/updateUserScore/")
async def update_scroe_list(item: userScore):

    value_list = item.value.split(",")
    db_manager.update_user_gacha(item.uid, value_list, item.date)

    return db_manager.fetch_user_scores_group_by_date(item.uid)


# 定义POST接口
@app.post("/dogking/allDaliyScores/")
async def fetch_user_daily_scores():

    return db_manager.fetch_user_daily_scores()


@app.post("/dogking/updateAdTime/")
async def fetch_user_daily_scores(id: int, date: str):

    return db_manager.update_adtime_date(id, date)


@app.post("/dogking/insertCustom/")
async def insert_custom_item(img: str, name: str):

    return db_manager.insert_custom_item(img, name)


@app.post("/dogking/delCustom/")
async def delete_custom_items():

    return db_manager.delete_custom_items()


@app.on_event("shutdown")
def shutdown_event():
    db_dog_score.close()
    db_dog_day_score.close()

TEXT_JSON_PATH = "/home/ubuntu/elsedocker/data/www/dist/texts.json"

@app.post("/write-text-json")
async def write_text_json(payload: dict = Body(...)):
    """
    将请求体 JSON 原样写入指定文件：
    /home/ubuntu/elsedocker/data/www/dist/texts.json
    """
    try:
        # 确保目录存在
        os.makedirs(os.path.dirname(TEXT_JSON_PATH), exist_ok=True)

        # 写入（UTF-8，保留中文，格式化缩进）
        with open(TEXT_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)

        return {"message": "ok", "path": TEXT_JSON_PATH}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"write failed: {e}")

@app.get("/read-text-json")
async def read_text_json():
    """
    读取 /home/ubuntu/elsedocker/data/www/dist/texts.json
    并返回 JSON 内容
    """
    try:
        if not os.path.exists(TEXT_JSON_PATH):
            raise HTTPException(status_code=404, detail="file not found")

        with open(TEXT_JSON_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)

        return data

    except json.JSONDecodeError:
        raise HTTPException(status_code=500, detail="invalid json format")

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"read failed: {e}")


@app.get("/rotation")
def get_monitoring_data(mode: str):
    try:
        target_angle = float(mode)  # 尝试将输入转换为浮点数
        if target_angle < 0 or target_angle > 360:
            raise ValueError
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid input. Please provide a number between 0 and 360.",
        )

    rotation_duration = 60  # 总周期 60 秒
    acceleration_phase = 50  # 旋转阶段持续 50 秒
    holding_phase = 10  # 维持阶段持续 10 秒
    rotation_speed = target_angle / acceleration_phase  # 每秒旋转角度
    arc_per_degree = 146.922 / 360  # 每度对应的弧长

    # 获取当前时间并计算已经经过的秒数
    now = datetime.utcnow()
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
    force = random.randint(600, 650)  # 力值 600-650 之间浮动
    speed = round(rotation_speed + random.uniform(-0.5, 0.5), 2)  # 速度微调
    rate = round(speed / 3 + random.uniform(-0.1, 0.1), 2)  # 设定比率浮动
    target_length = round(8.0 + random.uniform(0, 0.8), 2)  # 目标长度变化
    current_length = round(
        current_arc_length / 10 + random.uniform(-0.2, 0.2), 1
    )  # 当前长度
    progress = (
        round((current_angle / target_angle) * 100) if target_angle else 100
    )  # 进度百分比

    height = round(random.uniform(-0.05, 0.05), 2)  # 高度变化
    pitch_angle = round(random.uniform(-0.05, 0.05), 2)  # 俯仰角
    roll_angle = round(random.uniform(-0.2, 0.2), 2)  # 横滚角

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
