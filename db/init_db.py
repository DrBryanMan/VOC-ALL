"""
Database Initialization Script for VOC-ALL
Creates the 'voc_all' database in PostgreSQL and applies schema.sql and seed.sql.
"""

import os
import sys
from pathlib import Path
import psycopg2
from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT
from dotenv import load_dotenv

# Ensure UTF-8 output on Windows console
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

# Load environment variables
ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

DB_HOST = os.getenv("DB_HOST", "localhost")
DB_PORT = int(os.getenv("DB_PORT", 5432))
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")
DB_NAME = os.getenv("DB_NAME", "voc_all")


def create_database_if_not_exists():
    """Connects to the default 'postgres' database and creates DB_NAME if needed."""
    print(f"[*] Перевірка наявності бази даних '{DB_NAME}' на {DB_HOST}:{DB_PORT}...")
    conn = psycopg2.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        dbname="postgres",
    )
    conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)
    cursor = conn.cursor()

    cursor.execute(
        "SELECT 1 FROM pg_catalog.pg_database WHERE datname = %s", (DB_NAME,)
    )
    exists = cursor.fetchone()

    if not exists:
        print(f"[+] Базу даних '{DB_NAME}' не знайдено. Створюємо...")
        cursor.execute(f'CREATE DATABASE "{DB_NAME}" ENCODING "UTF8";')
        print(f"[✓] Базу даних '{DB_NAME}' успішно створено!")
    else:
        print(f"[i] База даних '{DB_NAME}' вже існує.")

    cursor.close()
    conn.close()


def apply_sql_file(file_path: Path):
    """Executes a SQL file on the target database."""
    print(f"[*] Застосування {file_path.name}...")
    conn = psycopg2.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        dbname=DB_NAME,
    )
    cursor = conn.cursor()

    with open(file_path, "r", encoding="utf-8") as f:
        sql = f.read()

    cursor.execute(sql)
    conn.commit()
    cursor.close()
    conn.close()
    print(f"[✓] {file_path.name} успішно виконано!")


def main():
    try:
        create_database_if_not_exists()

        schema_file = ROOT_DIR / "db" / "schema.sql"
        if schema_file.exists():
            apply_sql_file(schema_file)

        seed_file = ROOT_DIR / "db" / "seed.sql"
        if seed_file.exists():
            apply_sql_file(seed_file)

        print("\n[🎉] Базу даних повністю ініціалізовано та заповнено початковими даними!")
    except Exception as e:
        print(f"\n[❌] Помилка ініціалізації БД: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
