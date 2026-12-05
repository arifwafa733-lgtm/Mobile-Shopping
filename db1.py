import os
import oracledb

# ---------- Thick mode (Oracle Instant Client) ----------
INSTANT_CLIENT_DIR = r"C:\oracle\instantclient_23_26"

if not os.path.isfile(os.path.join(INSTANT_CLIENT_DIR, "oci.dll")):
    raise RuntimeError(f"oci.dll not found in: {INSTANT_CLIENT_DIR}")

# Must run once, before any connection or pool is created
oracledb.init_oracle_client(lib_dir=INSTANT_CLIENT_DIR)

# ---------- Connection info ----------
USER = "arif"
PASSWORD = "arif123"
DSN = "localhost:1521/orclpdb"   # use "localhost:1521/orcl" if your tables are in the CDB

_pool = None


def _get_pool():
    global _pool
    if _pool is None:
        _pool = oracledb.create_pool(
            user=USER,
            password=PASSWORD,
            dsn=DSN,
            min=1,
            max=5,
            increment=1,
        )
    return _pool


def get_connection():
    """Return one connection from the pool."""
    return _get_pool().acquire()


if __name__ == "__main__":
    # Quick test: py -3.13 db1.py
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 'Connected!' FROM dual")
                print(cur.fetchone()[0])
            print("Oracle version:", conn.version)
    except oracledb.DatabaseError as e:
        print("Database error:", e)