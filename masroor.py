import oracledb
from flask import render_template, request, redirect, url_for, session, flash

from core import (
    query, friendly_error, insert_with_id, INVALID_INPUT,
    login_required, view_or_admin
)


# ---------------- STOCK ----------------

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


# ---------------- PRODUCT ----------------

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


def register(app):
    app.add_url_rule("/stock", "stock", stock, methods=["GET", "POST"])
    app.add_url_rule("/product", "product", product, methods=["GET", "POST"])
    app.add_url_rule("/customers", "customers", customers, methods=["GET", "POST"])
