import { Router, type Request, type Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { Order } from "../models/Order.js";
import { TrackingEvent } from "../models/TrackingEvent.js";

const router = Router();


router.get(
  "/",
  asyncHandler(async (req: Request, res: Response) => {
    const raw = String(req.query.awb || req.query.orderId || req.query.query || "").trim();

    if (!raw) {
      res.status(400).json({
        success: false,
        error: "Please provide an AWB number or Order ID to track.",
      });
      return;
    }

    if (raw.length > 100) { res.status(400).json({ success: false, error: "Tracking reference is too long." }); return; }
    const clean = raw.toUpperCase();

    // Query MongoDB: check against AWB, orderId, or clientOrderId
    const order = await Order.findOne({
      $or: [
        { awb: clean },
        { orderId: clean },
        { clientOrderId: clean },
      ],
    })
      .collation({ locale: "en", strength: 2 })
      .select("awb orderId status serviceProvider")
      .lean();

    if (!order) {
      res.status(404).json({
        success: false,
        error: `No shipment found matching "${raw}".`,
      });
      return;
    }

    // Fetch tracking events (newest first)
    const events = await TrackingEvent.find({
      $or: [
        { orderId: order._id },
        { awb: order.awb },
      ],
    })
      .sort({ eventTimestamp: -1, createdAt: -1 })
      .limit(50)
      .select("statusCode statusText location source eventTimestamp createdAt")
      .lean();

    // Build history array for the frontend
    const history = events.map((ev) => ({
      status: ev.statusCode,
      activity: ev.statusText,
      location: ev.location || "",
      time: ev.eventTimestamp || ev.createdAt,
      source: ev.source,
    }));

    // Derive latest info from the most recent event
    const latest = events[0];

    res.json({
      success: true,
      awb: order.awb || clean,
      orderId: order.orderId || clean,
      status: order.status || "created",
      serviceProvider: order.serviceProvider || "",
      lastLocation: latest?.location || "",
      lastActivity: latest?.statusText || "",
      lastUpdated: latest?.eventTimestamp,
      history,
    });
  }),
);

export default router;
