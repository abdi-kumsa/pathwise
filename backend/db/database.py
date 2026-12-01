from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from dotenv import load_dotenv
import os

load_dotenv()

DB_USER     = os.getenv("DB_USER",     "pathwise_user")
DB_PASSWORD = os.getenv("DB_PASSWORD", "pathwise_pass")
DB_NAME     = os.getenv("DB_NAME",     "pathwise_db")
DB_HOST     = os.getenv("DB_HOST",     "localhost")
DB_PORT     = os.getenv("DB_PORT",     "5432")

DATABASE_URL = (
    os.getenv("DATABASE_URL")
    or f"postgresql://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{DB_NAME}"
)

# Pool sizing. SQLAlchemy's defaults (5 pooled + 10 overflow) can exceed a
# small managed plan's connection cap; set both to fit the plan when needed.
_POOL_SIZE    = int(os.getenv("DB_POOL_SIZE")    or 5)
_MAX_OVERFLOW = int(os.getenv("DB_MAX_OVERFLOW") or 10)

engine = create_engine(
    DATABASE_URL,
    pool_size=_POOL_SIZE,
    max_overflow=_MAX_OVERFLOW,
    pool_pre_ping=True,   # drop connections the server closed while idle
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
