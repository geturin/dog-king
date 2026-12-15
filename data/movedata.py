import plyvel
from DBManager import DBManager


def migrate_data(old_db_path, new_db_manager):
    """迁移旧 key-value 数据到新的 SQLite 数据库"""
    old_db = plyvel.DB(old_db_path, create_if_missing=False)

    for key, value in old_db:
        # 解码键值
        score = int(key.decode())  # 键是分数，转换为整数
        item_ids = (
            value.decode().split(",") if value else []
        )  # 值是逗号分隔的 item_id 列表

        # 一次性插入所有 item_ids
        if item_ids:  # 确保 item_ids 非空
            new_db_manager.update_scores(item_ids, score)

    old_db.close()


if __name__ == "__main__":
    db_manager = DBManager("./dogkingSQLite.db")
    migrate_data("./db/dog_king_score", db_manager)
