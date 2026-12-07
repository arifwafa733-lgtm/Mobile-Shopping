
import oracledb

DB_USER = "Ahmad"
DB_PASSWORD = "1212"
DB_HOST = "localhost"
DB_PORT = 1539
DB_SERVICE = "orclpdb"

def get_connection():
    try:
        connection = oracledb.connect(
            user=DB_USER,
            password=DB_PASSWORD,
            dsn=f"{DB_HOST}:{DB_PORT}/{DB_SERVICE}"
        )
        return connection

    except oracledb.Error as error:
        print("Database connection failed:", error)
        return None


if __name__ == "__main__":
    conn = get_connection()

    if conn:
        cursor = conn.cursor()

        cursor.execute("""
            SELECT
                SYS_CONTEXT('USERENV', 'DB_NAME'),
                SYS_CONTEXT('USERENV', 'SERVICE_NAME')
            FROM dual
        """)

        result = cursor.fetchone()
        print("Database Name:", result[0])
        print("Service Name:", result[1])

        cursor.close()
        conn.close()
        print("Connection closed.")
