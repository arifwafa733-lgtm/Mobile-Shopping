from functools import wraps
from datetime import date
import oracledb

from flask import (
    Flask, render_template, request, redirect,
    url_for, session, flash, abort
)
from werkzeug.security import generate_password_hash, check_password_hash

from db1 import get_connection

app = Flask(__name__)
app.secret_key = "mobile_shopping_change_this_secret"

# user roll

PERMISSIONS = {
    "ADMIN": ["dashboard", "product", "users", "stock", "orders", "employee", "customer"],
    "EMPLOYEE": ["dashboard", "product", "stock", "orders", "customer", "employee"],
    "CUSTOMER": ["product"],
}

VALID_ROLES = ("ADMIN", "EMPLOYEE", "CUSTOMER")


def permission_required(section):
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            role = session.get("role")
            if not role:
                return redirect(url_for("login"))
            if section not in PERMISSIONS.get(role, []):
                abort(403)
            return func(*args, **kwargs)
        return wrapper
    return decorator


# ---------------- DATABASE ----------------

def query(sql, params=None, fetch=False):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(sql, params or {})
        if fetch:
            return cursor.fetchall()
        conn.commit()
        return True
    finally:
        cursor.close()
        conn.close()


def friendly_error(e, what="record"):
    """Turn raw Oracle errors into short messages users can understand."""
    msg = str(e)
    app.logger.error("Database error (%s): %s", what, msg)

    if "ORA-00001" in msg:
        return (f"Duplicate {what}: this ID or value already exists. "
                f"Please use a different one.")
    if "ORA-02291" in msg:
        return ("Related record not found. Please check the User ID, "
                "Customer ID, Employee ID or Product ID you entered.")
    if "ORA-02292" in msg:
        return f"Cannot delete this {what}: it is used in other records."
    if "ORA-01400" in msg:
        return "A required field is empty. Please fill in all required fields."
    if "ORA-12899" in msg:
        return "One of the values is too long for its field."
    if "ORA-01722" in msg:
        return "Please enter a valid number."
    if "ORA-02290" in msg:
        return "One of the values is not allowed (check constraint failed)."
    return f"Database error while saving the {what}. Please check your input."


INVALID_INPUT = "Please fill in all fields with valid values."


def next_id(table, column):
    """Next free ID = highest existing ID + 1."""
    return query(
        f"SELECT NVL(MAX({column}), 0) + 1 FROM {table}", fetch=True
    )[0][0]


def insert_with_id(table, id_col, columns, params):
    """Insert a row using a generated ID.

    columns: list of column names (without the ID column).
    params:  dict with one key per column (same names, lower case).
    If the table is GENERATED ALWAYS AS IDENTITY (ORA-32795), the ID is
    skipped and Oracle generates it itself.
    """
    cols = ", ".join(columns)
    binds = ", ".join(f":{c.lower()}" for c in columns)
    try:
        sql = (f"INSERT INTO {table} ({id_col}, {cols}) "
               f"VALUES (:new_id, {binds})")
        query(sql, {**params, "new_id": next_id(table, id_col)})
    except oracledb.DatabaseError as e:
        if "ORA-32795" not in str(e):
            raise
        query(f"INSERT INTO {table} ({cols}) VALUES ({binds})", params)


# ---------------- DECORATORS ----------------

def login_required(func):
    @wraps(func)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return redirect(url_for("login"))
        return func(*args, **kwargs)
    return wrapper


def admin_required(func):
    @wraps(func)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return redirect(url_for("login"))
        if session.get("role") != "ADMIN":
            flash("Admin permission required")
            return redirect(url_for("product"))
        return func(*args, **kwargs)
    return wrapper


def view_or_admin(section):
    """View/search (GET) for roles that have the section.
    Add / edit / delete (POST) only for ADMIN."""
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            role = session.get("role")
            if not role:
                return redirect(url_for("login"))
            if section not in PERMISSIONS.get(role, []):
                flash("You do not have permission")
                return redirect(url_for("product"))
            if request.method != "GET" and role != "ADMIN":
                flash("View only - only ADMIN can add, edit or delete")
                return redirect(request.url)
            return func(*args, **kwargs)
        return wrapper
    return decorator


# ---------------- HOME / AUTH ----------------

@app.route("/")
def home():
    return redirect(url_for("login"))


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        selected_role = request.form.get("role", "").upper()

        if selected_role not in VALID_ROLES:
            flash("Please select a login type")
            return render_template("login.html")

        rows = query("""
            SELECT USER_ID, USERNAME, PASSWORD, USER_ROLE
            FROM USERS
            WHERE UPPER(USERNAME) = UPPER(:username)
        """, {"username": username}, fetch=True)

        user = rows[0] if rows else None

        if user and check_password_hash(user[2], password):
            db_role = (user[3] or "").upper()

            # selected login type must match the role stored in database
            if db_role != selected_role:
                flash(f"This account is not a {selected_role.title()} account")
                return render_template("login.html")

            session["user_id"] = user[0]
            session["username"] = user[1]
            session["role"] = db_role

            if db_role in ("ADMIN", "EMPLOYEE"):
                return redirect(url_for("dashboard"))
            return redirect(url_for("product"))

        flash("Invalid username or password")

    return render_template("login.html")


@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))


# ---------------- DASHBOARD ----------------

@app.route("/dashboard")
@permission_required("dashboard")
def dashboard():
    tables = {
        "products": "PRODUCT",
        "users": "USERS",
        "customers": "CUSTOMER",
        "employees": "EMPLOYEE",
        "stock": "STOCK",
        "orders": "ORDERS",
    }

    counts = {
        key: query(f"SELECT COUNT(*) FROM {table}", fetch=True)[0][0]
        for key, table in tables.items()
    }

    return render_template("dashboard.html", counts=counts)


# ---------------- EMPLOYEES ----------------

@app.route("/employees", methods=["GET", "POST"])
@view_or_admin("employee")
def employees():
    if request.method == "POST":
        action = request.form.get("action", "add")

        try:
            salary = request.form.get("e_salary")
            data = {
                "name": request.form["employee_name"],
                "phone": request.form.get("e_phone") or None,
                "salary": float(salary) if salary else None,
                "eid": int(request.form["employee_id"]),
            }

            if action == "update":
                query("""
                    UPDATE EMPLOYEE
                    SET EMPLOYEE_NAME = :name,
                        E_PHONE = :phone,
                        E_SALARY = :salary
                    WHERE EMPLOYEE_ID = :eid
                """, data)
                flash("Employee updated")
            else:
                query("""
                    INSERT INTO EMPLOYEE
                    (EMPLOYEE_ID, EMPLOYEE_NAME, E_PHONE, E_SALARY)
                    VALUES (:eid, :name, :phone, :salary)
                """, data)
                flash("Employee added")

        except (ValueError, KeyError):
            flash(INVALID_INPUT)
        except oracledb.Error as e:
            flash(friendly_error(e, "employee"))

        return redirect(url_for("employees"))

    rows = query("""
        SELECT EMPLOYEE_ID, EMPLOYEE_NAME, E_PHONE, E_SALARY
        FROM EMPLOYEE ORDER BY EMPLOYEE_ID
    """, fetch=True)

    # EDIT (admin only)
    edit_employee = None
    edit_id = request.args.get("edit")

    if edit_id and edit_id.isdigit() and session.get("role") == "ADMIN":
        result = query("""
            SELECT EMPLOYEE_ID, EMPLOYEE_NAME, E_PHONE, E_SALARY
            FROM EMPLOYEE WHERE EMPLOYEE_ID = :eid
        """, {"eid": int(edit_id)}, fetch=True)
        if result:
            edit_employee = result[0]

    return render_template(
        "employee.html",
        employees=rows,
        edit_employee=edit_employee,
    )


@app.route("/employees/delete/<int:eid>", methods=["POST"])
@admin_required
def delete_employee(eid):
    try:
        query("DELETE FROM EMPLOYEE WHERE EMPLOYEE_ID=:eid", {"eid": eid})
        flash("Employee deleted")
    except oracledb.Error as e:
        flash(friendly_error(e, "employee"))
    return redirect(url_for("employees"))


# ---------------- STOCK ----------------

@app.route("/stock", methods=["GET", "POST"])
@view_or_admin("stock")
def stock():
    if request.method == "POST":

        action = request.form.get("action")

        try:
            # ADD
            if action == "add":
                stock_id = int(request.form["stock_id"])
                product_id = int(request.form["product_id"])
                quantity = int(request.form["quantity"])

                if quantity < 0:
                    flash("Quantity cannot be negative!")
                    return redirect(url_for("stock"))

                existing = query(
                    "SELECT STOCK_ID FROM STOCK WHERE PRODUCT_ID = :product_id",
                    {"product_id": product_id}, fetch=True
                )

                if existing:
                    query("""
                        UPDATE STOCK
                        SET QUANTITY = QUANTITY + :quantity
                        WHERE PRODUCT_ID = :product_id
                    """, {"quantity": quantity, "product_id": product_id})
                    flash("Existing stock quantity updated!")
                else:
                    query("""
                        INSERT INTO STOCK (STOCK_ID, PRODUCT_ID, QUANTITY)
                        VALUES (:stock_id, :product_id, :quantity)
                    """, {
                        "stock_id": stock_id,
                        "product_id": product_id,
                        "quantity": quantity,
                    })
                    flash("New stock added successfully!")

            # UPDATE
            elif action == "update":
                stock_id = int(request.form["stock_id"])
                product_id = int(request.form["product_id"])
                quantity = int(request.form["quantity"])

                if quantity < 0:
                    flash("Quantity cannot be negative!")
                    return redirect(url_for("stock"))

                duplicate = query("""
                    SELECT STOCK_ID FROM STOCK
                    WHERE PRODUCT_ID = :product_id AND STOCK_ID <> :stock_id
                """, {"product_id": product_id, "stock_id": stock_id}, fetch=True)

                if duplicate:
                    flash("This product already has a stock record!")
                else:
                    query("""
                        UPDATE STOCK
                        SET PRODUCT_ID = :product_id, QUANTITY = :quantity
                        WHERE STOCK_ID = :stock_id
                    """, {
                        "product_id": product_id,
                        "quantity": quantity,
                        "stock_id": stock_id,
                    })
                    flash("Stock updated successfully!")

            # DELETE
            elif action == "delete":
                query(
                    "DELETE FROM STOCK WHERE STOCK_ID = :stock_id",
                    {"stock_id": int(request.form["stock_id"])}
                )
                flash("Stock deleted successfully!")

            else:
                flash("Invalid action!")

        except (ValueError, KeyError):
            flash("Please enter valid numeric values!")
        except oracledb.Error as e:
            flash(friendly_error(e, "stock record"))

        return redirect(url_for("stock"))

    # SEARCH
    search = request.args.get("search", "").strip()

    stocks = query("""
        SELECT S.STOCK_ID, S.PRODUCT_ID, P.PRODUCT_NAME, S.QUANTITY
        FROM STOCK S
        JOIN PRODUCT P ON S.PRODUCT_ID = P.PRODUCT_ID
        WHERE LOWER(P.PRODUCT_NAME) LIKE LOWER(:search)
        ORDER BY S.STOCK_ID
    """, {"search": f"%{search}%"}, fetch=True)

    product_list = query(
        "SELECT PRODUCT_ID, PRODUCT_NAME FROM PRODUCT ORDER BY PRODUCT_ID",
        fetch=True
    )

    # EDIT
    edit_stock = None
    edit_id = request.args.get("edit")

    if edit_id and edit_id.isdigit() and session.get("role") == "ADMIN":
        edit_rows = query("""
            SELECT STOCK_ID, PRODUCT_ID, QUANTITY
            FROM STOCK WHERE STOCK_ID = :stock_id
        """, {"stock_id": int(edit_id)}, fetch=True)
        if edit_rows:
            edit_stock = edit_rows[0]

    return render_template(
        "stock.html",
        stocks=stocks,
        product_list=product_list,
        edit_stock=edit_stock,
        search=search,
    )


# ---------------- ORDERS ----------------

def parse_order_date(value, old_date=None):
    """Return a date. Past dates are not allowed.
    On update, an unchanged old date is accepted (so status can still
    be edited on older orders)."""
    if not value:
        return None
    d = date.fromisoformat(value)
    if d < date.today():
        if old_date is not None and d == old_date:
            return d
        raise PastDateError()
    return d


class PastDateError(Exception):
    pass


@app.route("/orders", methods=["GET", "POST"])
@view_or_admin("orders")
def orders():
    if request.method == "POST":

        action = request.form.get("action")

        try:
            if action == "add":
                query("""
                    INSERT INTO ORDERS
                    (ORDER_ID, CUSTOMER_ID, TOTAL_AMOUNT, EMPLOYEE_ID, ORDER_DATE, STATUS)
                    VALUES (:oid, :cid, :amount, :eid, :order_date, :status)
                """, {
                    "oid": int(request.form["order_id"]),
                    "cid": int(request.form["customer_id"]),
                    "amount": float(request.form["total_amount"]),
                    "eid": int(request.form["employee_id"]),
                    "order_date": parse_order_date(request.form.get("order_date")),
                    "status": request.form.get("status"),
                })
                flash("Order added successfully.")

            elif action == "update":
                old = query(
                    "SELECT ORDER_DATE FROM ORDERS WHERE ORDER_ID = :oid",
                    {"oid": int(request.form["order_id"])}, fetch=True
                )
                old_date = None
                if old and old[0][0]:
                    old_date = old[0][0]
                    if hasattr(old_date, "date"):
                        old_date = old_date.date()
                query("""
                    UPDATE ORDERS
                    SET CUSTOMER_ID = :cid,
                        TOTAL_AMOUNT = :amount,
                        EMPLOYEE_ID = :eid,
                        ORDER_DATE = :order_date,
                        STATUS = :status
                    WHERE ORDER_ID = :oid
                """, {
                    "cid": int(request.form["customer_id"]),
                    "amount": float(request.form["total_amount"]),
                    "eid": int(request.form["employee_id"]),
                    "order_date": parse_order_date(
                        request.form.get("order_date"), old_date),
                    "status": request.form.get("status"),
                    "oid": int(request.form["order_id"]),
                })
                flash("Order updated successfully.")

            elif action == "delete":
                query(
                    "DELETE FROM ORDERS WHERE ORDER_ID = :oid",
                    {"oid": int(request.form["order_id"])}
                )
                flash("Order deleted successfully.")

        except PastDateError:
            flash("Order date cannot be an old date. Choose today or a future date.")
        except (ValueError, KeyError):
            flash(INVALID_INPUT)
        except oracledb.Error as e:
            flash(friendly_error(e, "order"))

        return redirect(url_for("orders"))

    # SEARCH
    search = request.args.get("search", "").strip()

    if search:
        rows = query("""
            SELECT ORDER_ID, CUSTOMER_ID, TOTAL_AMOUNT,
                   EMPLOYEE_ID, ORDER_DATE, STATUS
            FROM ORDERS
            WHERE LOWER(STATUS) LIKE LOWER(:search)
            ORDER BY ORDER_ID
        """, {"search": f"%{search}%"}, fetch=True)
    else:
        rows = query("""
            SELECT ORDER_ID, CUSTOMER_ID, TOTAL_AMOUNT,
                   EMPLOYEE_ID, ORDER_DATE, STATUS
            FROM ORDERS
            ORDER BY ORDER_ID
        """, fetch=True)

    customer_list = query(
        "SELECT CUSTOMER_ID, CUSTOMER_NAME FROM CUSTOMER ORDER BY CUSTOMER_ID",
        fetch=True
    )
    employee_list = query(
        "SELECT EMPLOYEE_ID, EMPLOYEE_NAME FROM EMPLOYEE ORDER BY EMPLOYEE_ID",
        fetch=True
    )

    # EDIT
    edit_order = None
    edit_id = request.args.get("edit")

    if edit_id and edit_id.isdigit() and session.get("role") == "ADMIN":
        result = query("""
            SELECT ORDER_ID, CUSTOMER_ID, TOTAL_AMOUNT,
                   EMPLOYEE_ID, ORDER_DATE, STATUS
            FROM ORDERS WHERE ORDER_ID = :oid
        """, {"oid": int(edit_id)}, fetch=True)
        if result:
            edit_order = result[0]

    return render_template(
        "orders.html",
        orders=rows,
        customer_list=customer_list,
        employee_list=employee_list,
        edit_order=edit_order,
        search=search,
        today=date.today().isoformat(),
    )


# ---------------- USER MANAGEMENT ----------------

@app.route("/users", methods=["GET", "POST"])
@admin_required
def users():
    if request.method == "POST":
        action = request.form.get("action", "update")

        try:
            # ---------- ADD USER ----------
            if action == "add":
                username = request.form.get("username", "").strip()
                password = request.form.get("password", "").strip()
                phone = request.form.get("phone", "").strip() or None
                role = request.form.get("user_role", "")

                if not username or not password:
                    flash("Username and password are required.")
                elif role not in VALID_ROLES:
                    flash("Invalid user role.")
                elif query(
                    "SELECT USER_ID FROM USERS WHERE UPPER(USERNAME) = UPPER(:u)",
                    {"u": username}, fetch=True
                ):
                    flash("This username already exists.")
                else:
                    new_id = query(
                        "SELECT NVL(MAX(USER_ID), 0) + 1 FROM USERS", fetch=True
                    )[0][0]

                    query("""
                        INSERT INTO USERS (USER_ID, USERNAME, PASSWORD, PHONE, USER_ROLE)
                        VALUES (:id, :u, :p, :ph, :r)
                    """, {
                        "id": new_id,
                        "u": username,
                        "p": generate_password_hash(password),
                        "ph": phone,
                        "r": role,
                    })
                    flash("User added successfully.")

                return redirect(url_for("users"))

            # ---------- DELETE USER ----------
            if action == "delete":
                user_id = int(request.form["user_id"])

                if user_id == int(session.get("user_id")):
                    flash("You cannot delete your own account.")
                else:
                    query("DELETE FROM USERS WHERE USER_ID = :id", {"id": user_id})
                    flash("User deleted successfully.")

                return redirect(url_for("users"))

            # ---------- UPDATE USERNAME / ROLE / PASSWORD ----------
            user_id = int(request.form["user_id"])
            new_username = request.form.get("username", "").strip()
            role = request.form["user_role"]
            password = request.form.get("password", "").strip()

            if not new_username:
                flash("Username cannot be empty.")
                return redirect(url_for("users"))

            if role not in VALID_ROLES:
                flash("Invalid user role.")
                return redirect(url_for("users"))

            if query(
                "SELECT USER_ID FROM USERS "
                "WHERE UPPER(USERNAME) = UPPER(:u) AND USER_ID <> :id",
                {"u": new_username, "id": user_id}, fetch=True
            ):
                flash("This username already exists.")
                return redirect(url_for("users"))

            if password:
                query("""
                    UPDATE USERS
                    SET USERNAME = :username, USER_ROLE = :role,
                        PASSWORD = :password
                    WHERE USER_ID = :user_id
                """, {
                    "username": new_username,
                    "role": role,
                    "password": generate_password_hash(password),
                    "user_id": user_id,
                })
            else:
                query("""
                    UPDATE USERS
                    SET USERNAME = :username, USER_ROLE = :role
                    WHERE USER_ID = :user_id
                """, {"username": new_username, "role": role,
                      "user_id": user_id})

            # keep the session name correct if admin renamed own account
            if user_id == int(session.get("user_id")):
                session["username"] = new_username

            flash("User updated successfully.")

        except (ValueError, KeyError):
            flash(INVALID_INPUT)
        except oracledb.Error as e:
            flash(friendly_error(e, "user"))

        return redirect(url_for("users"))

    search = request.args.get("search", "").strip()

    if search:
        rows = query("""
            SELECT USER_ID, USERNAME, PHONE, USER_ROLE
            FROM USERS
            WHERE LOWER(USERNAME) LIKE LOWER(:search)
            ORDER BY USER_ID
        """, {"search": f"%{search}%"}, fetch=True)
    else:
        rows = query("""
            SELECT USER_ID, USERNAME, PHONE, USER_ROLE
            FROM USERS ORDER BY USER_ID
        """, fetch=True)

    return render_template("users.html", users=rows, search=search)


# ---------------- PRODUCT ----------------

@app.route("/product", methods=["GET", "POST"])
@login_required
def product():
    if request.method == "POST":

        if session.get("role") != "ADMIN":
            flash("Only ADMIN can manage products.")
            return redirect(url_for("product"))

        action = request.form.get("action")

        try:
            if action == "add":
                insert_with_id(
                    "PRODUCT", "PRODUCT_ID",
                    ["USER_ID", "PRODUCT_NAME", "COLOR", "MODEL", "PRICE"],
                    {
                        "user_id": int(request.form["user_id"]),
                        "product_name": request.form["product_name"],
                        "color": request.form.get("color"),
                        "model": request.form.get("model"),
                        "price": float(request.form["price"]),
                    },
                )
                flash("Product added successfully.")

            elif action == "update":
                query("""
                    UPDATE PRODUCT
                    SET USER_ID = :user_id,
                        PRODUCT_NAME = :name,
                        COLOR = :color,
                        MODEL = :model,
                        PRICE = :price
                    WHERE PRODUCT_ID = :product_id
                """, {
                    "user_id": int(request.form["user_id"]),
                    "name": request.form["product_name"],
                    "color": request.form.get("color"),
                    "model": request.form.get("model"),
                    "price": float(request.form["price"]),
                    "product_id": int(request.form["product_id"]),
                })
                flash("Product updated successfully.")

            elif action == "delete":
                query(
                    "DELETE FROM PRODUCT WHERE PRODUCT_ID = :product_id",
                    {"product_id": int(request.form["product_id"])}
                )
                flash("Product deleted successfully.")

        except (ValueError, KeyError):
            flash(INVALID_INPUT)
        except oracledb.Error as e:
            flash(friendly_error(e, "product"))

        return redirect(url_for("product"))

    search = request.args.get("search", "").strip()

    if search:
        products = query("""
            SELECT PRODUCT_ID, USER_ID, PRODUCT_NAME, COLOR, MODEL, PRICE
            FROM PRODUCT
            WHERE LOWER(PRODUCT_NAME) LIKE LOWER(:search)
               OR LOWER(MODEL) LIKE LOWER(:search)
            ORDER BY PRODUCT_ID
        """, {"search": f"%{search}%"}, fetch=True)
    else:
        products = query("""
            SELECT PRODUCT_ID, USER_ID, PRODUCT_NAME, COLOR, MODEL, PRICE
            FROM PRODUCT ORDER BY PRODUCT_ID
        """, fetch=True)

    edit_product = None
    edit_id = request.args.get("edit")

    if edit_id and edit_id.isdigit() and session.get("role") == "ADMIN":
        result = query("""
            SELECT PRODUCT_ID, USER_ID, PRODUCT_NAME, COLOR, MODEL, PRICE
            FROM PRODUCT WHERE PRODUCT_ID = :product_id
        """, {"product_id": int(edit_id)}, fetch=True)
        if result:
            edit_product = result[0]

    return render_template(
        "product.html",
        products=products,
        edit_product=edit_product,
        search=search,
    )


# ---------------- CUSTOMER ----------------

@app.route("/customers", methods=["GET", "POST"])
@view_or_admin("customer")
def customers():
    if request.method == "POST":

        action = request.form.get("action")

        try:
            if action == "add":
                customer_id = int(request.form["customer_id"])
                params = {
                    "customer_id": customer_id,
                    # no user box: default = logged-in ADMIN
                    "user_id": int(session["user_id"]),
                    "customer_name": request.form["customer_name"],
                    "c_phone": request.form.get("phone"),
                    "c_address": request.form.get("address"),
                }
                try:
                    query("""
                        INSERT INTO CUSTOMER
                        (CUSTOMER_ID, USER_ID, CUSTOMER_NAME, C_PHONE, C_ADDRESS)
                        VALUES (:customer_id, :user_id, :customer_name,
                                :c_phone, :c_address)
                    """, params)
                except oracledb.DatabaseError as e:
                    # identity column: let Oracle generate the ID itself
                    if "ORA-32795" not in str(e):
                        raise
                    params.pop("customer_id")
                    query("""
                        INSERT INTO CUSTOMER
                        (USER_ID, CUSTOMER_NAME, C_PHONE, C_ADDRESS)
                        VALUES (:user_id, :customer_name, :c_phone, :c_address)
                    """, params)
                flash("Customer added successfully.")

            elif action == "update":
                query("""
                    UPDATE CUSTOMER
                    SET CUSTOMER_NAME = :name,
                        C_PHONE = :phone,
                        C_ADDRESS = :address
                    WHERE CUSTOMER_ID = :customer_id
                """, {
                    "name": request.form["customer_name"],
                    "phone": request.form.get("phone"),
                    "address": request.form.get("address"),
                    "customer_id": int(request.form["customer_id"]),
                })
                flash("Customer updated successfully.")

            elif action == "delete":
                query(
                    "DELETE FROM CUSTOMER WHERE CUSTOMER_ID = :customer_id",
                    {"customer_id": int(request.form["customer_id"])}
                )
                flash("Customer deleted successfully.")

        except (ValueError, KeyError):
            flash(INVALID_INPUT)
        except oracledb.Error as e:
            flash(friendly_error(e, "customer"))

        return redirect(url_for("customers"))

    search = request.args.get("search", "").strip()

    if search:
        rows = query("""
            SELECT CUSTOMER_ID, USER_ID, CUSTOMER_NAME, C_PHONE, C_ADDRESS
            FROM CUSTOMER
            WHERE LOWER(CUSTOMER_NAME) LIKE LOWER(:search)
               OR LOWER(C_PHONE) LIKE LOWER(:search)
            ORDER BY CUSTOMER_ID
        """, {"search": f"%{search}%"}, fetch=True)
    else:
        rows = query("""
            SELECT CUSTOMER_ID, USER_ID, CUSTOMER_NAME, C_PHONE, C_ADDRESS
            FROM CUSTOMER ORDER BY CUSTOMER_ID
        """, fetch=True)

    edit_customer = None
    edit_id = request.args.get("edit")

    if edit_id and edit_id.isdigit() and session.get("role") == "ADMIN":
        result = query("""
            SELECT CUSTOMER_ID, USER_ID, CUSTOMER_NAME, C_PHONE, C_ADDRESS
            FROM CUSTOMER WHERE CUSTOMER_ID = :customer_id
        """, {"customer_id": int(edit_id)}, fetch=True)
        if result:
            edit_customer = result[0]

    return render_template(
        "customer.html",
        customers=rows,
        edit_customer=edit_customer,
        search=search,
    )


# ---------------- RUN ----------------

if __name__ == "__main__":
    app.run(debug=True)