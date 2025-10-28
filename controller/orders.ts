import { Router } from "express";
import conn from "../db/dbconnect";
import { authMiddleware } from "../middleware/auth_middleware";
import { ResultSetHeader, RowDataPacket } from "mysql2";
import { Games } from "../model/game_int";
import { upload } from "./upload";
import { order } from "../model/orders_int";

export const router = Router();

//all orderItems
router.get("/onCart/:uid", async (req, res) => {
  const { uid } = req.params;
  try {
    const [rows] = await conn.query(
      "SELECT i.*, g.* FROM orderItems i JOIN games g ON i.game_id = g.game_id WHERE i.user_id = ?  AND i.state = 'add cart'",
      [Number(uid)]
    );
    res.status(200).json(rows);
    console.log("game on cart: ", rows);
  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ error: err.message });
  }
});
//--------------------------------------------------------
// state = add cart
router.post("/addCart/:gameId/", authMiddleware, async (req, res) => {
  const gid = parseInt(req.params.gameId);
  const uid = parseInt(req.user.userId);

  console.log("[backend]: game id", gid);
  console.log("[backend]: user id", uid);

  try {
    // ตรวจสอบค่าเบื้องต้น
    if (!gid || !uid) {
      return res.status(400).json({
        message: "Missing gameId, userId value!",
      });
    }

    const [games] = await conn.query<RowDataPacket[]>(
      "SELECT name, price FROM games WHERE game_id = ?",
      [gid]
    );
    if (games.length === 0) {
      throw new Error("Game not found");
    }
    const gamePrice = games[0].price;

    //ตรวจสอบว่า user เคยซื้อเกมนี้แล้วหรือยัง
    const [boughtItems] = await conn.query(
      "SELECT * FROM orderItems WHERE game_id = ? AND user_id = ? AND state = 'buyed'",
      [gid, uid]
    );

    if ((boughtItems as any[]).length > 0) {
      return res
        .status(409)
        .json({ message: "Conflict: You have already bought this game!" });
    }

    const [checkStatus] = await conn.query(
      "SELECT * FROM orderItems WHERE game_id = ? AND user_id = ? AND state = 'check order'",
      [gid, uid]
    );

    if ((checkStatus as any[]).length > 0) {
      await conn.query(
        "UPDATE orderItems SET state = 'add cart', price = ? WHERE game_id = ? AND user_id = ?",
        [gamePrice, gid, uid]
      );
      return res.status(200).json({
        message: "Cancel check order ,Order updated to add cart successfully.",
      });
    }
    const [insertResult] = await conn.query(
      "INSERT INTO orderItems (game_id, user_id, price, state) VALUES (?, ?, ?, ?)",
      [gid, uid, gamePrice, "add cart"]
    );

    if ((insertResult as any).affectedRows === 0) {
      return res.status(500).json({ message: "Failed to add item to cart." });
    }

    res.status(200).json({ message: "Game added to cart successfully!" });
  } catch (e) {
    console.error("Error during add cart process:", e);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});
//-------------------------------------------------------
// state = 2 :pre data order
router.put("/checkOrder/:gameId", async (req, res) => {
  const gid = parseInt(req.params.gameId);
  const uid = req.user.userId;
  console.log("[backend]:game id", gid);
  console.log("[backend]:user id", uid);
  try {
    if (!gid || !uid) {
      return res
        .status(400)
        .json({ message: "not found gameId or userId or price value!" });
    }

    const [games] = await conn.query<RowDataPacket[]>(
      "SELECT name, price FROM games WHERE game_id = ?",
      [gid]
    );
    if (games.length === 0) {
      throw new Error("Game not found");
    }
    const gamePrice = games[0].price;
    const checkItems =
      "SELECT * FROM orderItems WHERE game_id = ? AND user_id = ? AND state ='add cart";
    if (checkItems.length == 0) {
      return res.status(401).json({ message: "Invalid order on cart" });
    }
    if (checkItems.length > 0) {
      return res.status(409).json({ message: "this game is already!" });
    }
    const [results] = await conn.query(
      "UPDATE orderItems SET state = 'check', price = ? WHERE game_id = ? AND user_id = ?",
      [gamePrice, gid, uid]
    );
  } catch (e) {
    console.log("Error during add cart process", e);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});
//-------------------------------------------------------
router.delete("/removeItem/:itemId", authMiddleware, async (req, res) => {
  const itemId = parseInt(req.params.itemId);
  console.log("Data from Token (authMiddleware):", req.user);
  const userId = req.user.userId; // ID จาก Token

  try {
    if (!itemId) {
      return res.status(400).json({ message: "Item ID is required." });
    }

    // 1. ตรวจสอบก่อนว่าสินค้านี้ (item_oid) เป็นของ user คนนี้จริงหรือไม่
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT user_id FROM orderItems WHERE item_oid = ?",
      [itemId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Item not found in cart." });
    }
    // ตรวจสอบว่า user_id ตรงกับ userId จาก token หรือไม่
    if (rows[0].user_id !== userId) {
      return res
        .status(403)
        .json({ message: "Forbidden: Item does not belong to you." });
    }

    // 2. ถ้าทุกอย่างถูกต้อง, สั่งลบ
    const [deleteResult] = await conn.query(
      "DELETE FROM orderItems WHERE item_oid = ?",
      [itemId]
    );

    const header = deleteResult as ResultSetHeader;
    if (header.affectedRows === 0) {
      return res.status(404).json({ message: "Item not found." });
    }

    // 3. ส่งสถานะสำเร็จกลับไป
    res.status(200).json({ message: "Item removed successfully." });
  } catch (error) {
    console.error("Error deleting cart item:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});
