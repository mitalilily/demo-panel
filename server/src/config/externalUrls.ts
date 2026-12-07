/**
 * All external / third-party URLs used across the server.
 * Grouped by service provider — each section defines a `baseUrl`
 * and endpoints are built from it so we never duplicate the origin.
 * Every value falls back to an env-var override per environment.
 */

const delhiveryBase =
  process.env.DELHIVERY_BASE_URL || "https://track.delhivery.com";

const xpressbeesBase =
  process.env.XPRESSBEES_API_URL || "https://shipment.xpressbees.com";

const ekartBase =
  process.env.EKART_API_URL || "https://app.elite.ekartlogistics.in";

const shadowfaxBase =
  process.env.SHADOWFAX_BASE_URL || "https://dale.shadowfax.in/api";

const shadowfaxQrBase =
  process.env.SHADOWFAX_QR_BASE_URL || "https://saruman.shadowfax.in/api";

const shipexBase =
  process.env.SHIPEX_BASE_URL || "https://api.shipexindia.com";

const amazonShippingBase =
  process.env.AMAZON_SHIPPING_BASE_URL ||
  process.env.AMAZON_SHIPPING_API_BASE ||
  "https://sellingpartnerapi-eu.amazon.com";

const fshipBase =
  process.env.FSHIP_BASE_URL || "https://capi.fship.in";

// Delhivery B2B (LTL — Less-than-Truckload) — separate base URL from B2C.
// Prod: https://ltl-clients-api.delhivery.com
// Dev:  https://ltl-clients-api-dev.delhivery.com
const delhiveryB2bBase =
  process.env.DELHIVERY_B2B_BASE_URL || "https://ltl-clients-api.delhivery.com";

export const externalUrls = {
  google: {
    /** Google OAuth2 user info endpoint */
    userInfo:
      process.env.GOOGLE_USERINFO_URL ||
      "https://www.googleapis.com/oauth2/v2/userinfo",
  },

  pincode: {
    /** Primary pincode CSV dataset (dropdev) */
    csvPrimary:
      process.env.PINCODE_CSV_PRIMARY_URL ||
      "https://raw.githubusercontent.com/dropdevrahul/pincodes-india/main/pincode.csv",

    /** Secondary/fallback pincode CSV dataset (kishorek) */
    csvFallback:
      process.env.PINCODE_CSV_SECONDARY_URL ||
      "https://raw.githubusercontent.com/kishorek/India-Codes/master/csv/pincodes.csv",

    /** Postal pincode lookup API */
    lookupApi:
      process.env.PINCODE_API_URL || "https://api.postalpincode.in",
  },

  delhivery: {
    baseUrl: delhiveryBase,

    /** Pincode serviceability endpoint */
    serviceability:
      process.env.DELHIVERY_PINCODE_URL ||
      `${delhiveryBase}/c/api/pin-codes/json/`,

    /** Heavy/surface serviceability endpoint */
    heavyServiceability:
      process.env.DELHIVERY_HEAVY_SERVICEABILITY_URL ||
      `${delhiveryBase}/api/dc/fetch/serviceability/pincode`,

    /** Expected TAT endpoint */
    expectedTat:
      process.env.DELHIVERY_EXPECTED_TAT_URL ||
      `${delhiveryBase}/api/dc/expected_tat`,

    /** Create order / shipment endpoint */
    createOrder:
      process.env.DELHIVERY_CREATE_ORDER_URL ||
      `${delhiveryBase}/api/cmu/create.json`,

    /** Create client warehouse / pickup location endpoint */
    createWarehouse:
      process.env.DELHIVERY_CREATE_WAREHOUSE_URL ||
      `${delhiveryBase}/api/backend/clientwarehouse/create/`,

    /** Edit client warehouse / pickup location endpoint */
    editWarehouse:
      process.env.DELHIVERY_EDIT_WAREHOUSE_URL ||
      `${delhiveryBase}/api/backend/clientwarehouse/edit/`,

    /** List client warehouses / pickup locations endpoint */
    listWarehouses:
      process.env.DELHIVERY_LIST_WAREHOUSES_URL ||
      `${delhiveryBase}/api/backend/clientwarehouse/`,

    /** Single waybill fetch endpoint */
    fetchWaybill:
      process.env.DELHIVERY_FETCH_WAYBILL_URL ||
      `${delhiveryBase}/waybill/api/fetch/json/`,

    /** Bulk waybill fetch endpoint */
    bulkWaybill:
      process.env.DELHIVERY_BULK_WAYBILL_URL ||
      `${delhiveryBase}/waybill/api/bulk/json/`,

    /** Tracking API (GET ?waybill=xxx) */
    tracking:
      process.env.DELHIVERY_TRACKING_URL ||
      `${delhiveryBase}/api/v1/packages/json/`,

    /** Cancel / Edit shipment endpoint (POST) */
    editOrder:
      process.env.DELHIVERY_EDIT_ORDER_URL ||
      `${delhiveryBase}/api/p/edit`,

    /** E-waybill update endpoint base (PUT /api/rest/ewaybill/{waybill}/) */
    ewaybill:
      process.env.DELHIVERY_EWAYBILL_URL ||
      `${delhiveryBase}/api/rest/ewaybill`,

    /** Pickup request endpoint */
    pickupRequest:
      process.env.DELHIVERY_PICKUP_URL ||
      `${delhiveryBase}/fm/request/new/`,

    /** Packing slip / shipping label data endpoint */
    packingSlip:
      process.env.DELHIVERY_PACKING_SLIP_URL ||
      `${delhiveryBase}/api/p/packing_slip`,

    /** Invoice shipping charge / rate calculation endpoint */
    invoiceCharges:
      process.env.DELHIVERY_INVOICE_CHARGES_URL ||
      `${delhiveryBase}/api/kinko/v1/invoice/charges/.json`,

    /** NDR action endpoint (async) */
    ndrAction:
      process.env.DELHIVERY_NDR_URL ||
      `${delhiveryBase}/api/p/update`,

    /** NDR UPL status endpoint base (GET /api/cmu/get_bulk_upl/{uplId}) */
    ndrStatus:
      process.env.DELHIVERY_NDR_STATUS_URL ||
      `${delhiveryBase}/api/cmu/get_bulk_upl`,
  },

  xpressbees: {
    baseUrl: xpressbeesBase,

    /** Login endpoint (returns JWT token) */
    franchiseLogin:
      process.env.XPRESSBEES_LOGIN_URL ||
      process.env.XPRESSBEES_FRANCHISE_LOGIN_URL ||
      `${xpressbeesBase}/api/users/login`,

    /** List available Xpressbees couriers */
    couriers:
      process.env.XPRESSBEES_COURIERS_URL ||
      `${xpressbeesBase}/api/courier`,

    /** Price calculator / courier serviceability */
    calculatePricing:
      process.env.XPRESSBEES_CALCULATE_PRICING_URL ||
      `${xpressbeesBase}/api/courier/serviceability`,

    /** Create forward shipment order endpoint */
    createOrder:
      process.env.XPRESSBEES_CREATE_ORDER_URL ||
      `${xpressbeesBase}/api/shipments2`,

    /** Create reverse pickup shipment endpoint */
    reverseOrder:
      process.env.XPRESSBEES_REVERSE_ORDER_URL ||
      `${xpressbeesBase}/api/reverseshipments`,

    /** B2B create shipment endpoint (Franchise B2B custom API) */
    createB2bOrder:
      process.env.XPRESSBEES_B2B_CREATE_ORDER_URL ||
      `${xpressbeesBase}/api/b2b/shipments`,

    /** B2B cancel shipment endpoint */
    cancelB2bOrder:
      process.env.XPRESSBEES_B2B_CANCEL_URL ||
      `${xpressbeesBase}/api/b2b/shipments/cancel_shipment`,

    /** Track shipment endpoint */
    tracking:
      process.env.XPRESSBEES_TRACKING_URL ||
      `${xpressbeesBase}/api/shipments2/track`,

    /** Cancel shipment endpoint */
    cancel:
      process.env.XPRESSBEES_CANCEL_URL ||
      `${xpressbeesBase}/api/shipments2/cancel`,

    /** Generate manifest / pickup endpoint */
    pickupRequest:
      process.env.XPRESSBEES_PICKUP_URL ||
      `${xpressbeesBase}/api/shipments2/manifest`,

    /** NDR / exception list endpoint */
    ndr:
      process.env.XPRESSBEES_NDR_URL ||
      `${xpressbeesBase}/api/ndr`,

    /** NDR action endpoint */
    ndrCreate:
      process.env.XPRESSBEES_NDR_CREATE_URL ||
      `${xpressbeesBase}/api/ndr/create`,
  },

  ekart: {
    baseUrl: ekartBase,

    /** Auth token endpoint */
    authUrl:
      process.env.EKART_AUTH_URL ||
      `${ekartBase}/integrations/v2/auth/token`,

    /** Serviceability endpoint (elite) */
    serviceability:
      process.env.EKART_SERVICEABILITY_URL ||
      `${ekartBase}/api/v2/serviceability`,

    /** Bulk serviceability endpoint base */
    bulkServiceability:
      process.env.EKART_BULK_SERVICEABILITY_URL ||
      `${ekartBase}/data/serviceability/bulk`,

    /** Pickup/drop/package serviceability endpoint */
    laneServiceability:
      process.env.EKART_LANE_SERVICEABILITY_URL ||
      `${ekartBase}/data/v3/serviceability`,

    /** Create order endpoint */
    createOrder:
      process.env.EKART_CREATE_ORDER_URL ||
      `${ekartBase}/api/v1/package/create`,

    /** Download packing labels */
    label:
      process.env.EKART_LABEL_URL ||
      `${ekartBase}/api/v1/package/label`,

    /** Download/generated manifest */
    manifest:
      process.env.EKART_MANIFEST_URL ||
      `${ekartBase}/data/v2/generate/manifest`,

    /** Create pickup address endpoint */
    createPickupAddress:
      process.env.EKART_CREATE_PICKUP_URL ||
      `${ekartBase}/api/v2/address`,

    /** List all pickup addresses endpoint */
    listPickupAddresses:
      process.env.EKART_LIST_PICKUPS_URL ||
      `${ekartBase}/api/v2/addresses`,

    /** List configured webhooks */
    webhooks:
      process.env.EKART_WEBHOOKS_URL ||
      `${ekartBase}/api/v2/webhook`,

    /** Track order endpoint (GET /api/v1/track/{id}) */
    tracking:
      process.env.EKART_TRACKING_URL ||
      `${ekartBase}/api/v1/track`,

    /** Raw Elite tracking endpoint base (GET /data/v1/elite/track/{wbn}) */
    rawTracking:
      process.env.EKART_RAW_TRACKING_URL ||
      `${ekartBase}/data/v1/elite/track`,

    /** NDR action endpoint (POST) */
    ndrAction:
      process.env.EKART_NDR_URL ||
      `${ekartBase}/api/v2/package/ndr`,

    /** Cancel order endpoint (DELETE /api/v1/package/cancel) */
    cancelOrder:
      process.env.EKART_CANCEL_URL ||
      `${ekartBase}/api/v1/package/cancel`,

    /** Set preferred dispatch date for delayed dispatch shipments */
    dispatchDate:
      process.env.EKART_DISPATCH_DATE_URL ||
      `${ekartBase}/data/shipment/dispatch-date`,

    /** Update EWBN for a shipment */
    ewbn:
      process.env.EKART_EWBN_URL ||
      `${ekartBase}/data/shipment/ewbn`,

    /** Shipping rate estimate */
    pricingEstimate:
      process.env.EKART_PRICING_ESTIMATE_URL ||
      `${ekartBase}/data/pricing/estimate`,

    // Apptmyz B2B API endpoints (separate base URL)
    /** Apptmyz base URL (B2B API for tracking, cancel, etc.) */
    apptmyzBaseUrl:
      process.env.EKART_APPTMYZ_BASE_URL ||
      "https://ekart.apptmyz.com/flipkart",

    /** Apptmyz login endpoint */
    apptmyzLogin: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/login`,

    /** Apptmyz track order endpoint */
    apptmyzTrack: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/order/track`,

    /** Apptmyz cancel order endpoint */
    apptmyzCancel: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/order/cancel`,

    /** Apptmyz cancel reasons master */
    apptmyzCancelReasons: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/cancelreasons`,

    /** Apptmyz create pickup request */
    apptmyzCreatePickup: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/create/prqs`,
  },

  shadowfax: {
    baseUrl: shadowfaxBase,

    /** Unified pincode serviceability */
    serviceability:
      process.env.SHADOWFAX_SERVICEABILITY_URL ||
      `${shadowfaxBase}/v1/clients/serviceability/`,

    /** Generate marketplace AWBs */
    generateAwb:
      process.env.SHADOWFAX_GENERATE_AWB_URL ||
      `${shadowfaxBase}/v3/clients/generate_marketplace_awb/`,

    /** Generate reverse pickup AWBs */
    reverseGenerateAwb:
      process.env.SHADOWFAX_REVERSE_GENERATE_AWB_URL ||
      `${shadowfaxBase}/v3/clients/orders/generate_awb/`,

    /** Marketplace and warehouse forward order creation */
    createOrder:
      process.env.SHADOWFAX_CREATE_ORDER_URL ||
      `${shadowfaxBase}/v3/clients/orders/`,

    /** Reverse pickup request creation */
    createReversePickup:
      process.env.SHADOWFAX_REVERSE_CREATE_PICKUP_URL ||
      `${shadowfaxBase}/v3/clients/requests`,

    /** Single order tracking v4 */
    tracking:
      process.env.SHADOWFAX_TRACKING_URL ||
      `${shadowfaxBase}/v4/clients/orders`,

    /** Single reverse pickup tracking v4 */
    reverseTracking:
      process.env.SHADOWFAX_REVERSE_TRACKING_URL ||
      `${shadowfaxBase}/v4/clients/requests`,

    /** Bulk order tracking v4 */
    bulkTracking:
      process.env.SHADOWFAX_BULK_TRACKING_URL ||
      `${shadowfaxBase}/v4/clients/bulk_track/`,

    /** Bulk reverse pickup tracking v4 */
    reverseBulkTracking:
      process.env.SHADOWFAX_REVERSE_BULK_TRACKING_URL ||
      `${shadowfaxBase}/v4/clients/requests/bulk_query`,

    /** Update order details/status */
    updateOrder:
      process.env.SHADOWFAX_UPDATE_ORDER_URL ||
      `${shadowfaxBase}/v3/clients/order_update/`,

    /** Update reverse pickup customer/order data */
    updateReverseOrder:
      process.env.SHADOWFAX_REVERSE_UPDATE_ORDER_URL ||
      `${shadowfaxBase}/v1/clients/order_update/`,

    /** Update reverse pickup QC flag */
    updateReverseQc:
      process.env.SHADOWFAX_REVERSE_UPDATE_QC_URL ||
      `${shadowfaxBase}/v2/clients/requests/update_qc/`,

    /** Cancel order */
    cancelOrder:
      process.env.SHADOWFAX_CANCEL_ORDER_URL ||
      `${shadowfaxBase}/v3/clients/orders/cancel/`,

    /** Cancel reverse pickup */
    cancelReversePickup:
      process.env.SHADOWFAX_REVERSE_CANCEL_PICKUP_URL ||
      `${shadowfaxBase}/v2/clients/requests/mark_cancel`,

    /** Escalation/support issue */
    escalation:
      process.env.SHADOWFAX_ESCALATION_URL ||
      `${shadowfaxBase}/v1/clients/support/issue/`,

    /** POD details for delivered/RTS-D orders */
    podDetails:
      process.env.SHADOWFAX_POD_DETAILS_URL ||
      `${shadowfaxBase}/v1/clients/pod_details/`,

    /** QR code generation */
    qrCode:
      process.env.SHADOWFAX_QR_CODE_URL ||
      `${shadowfaxQrBase}/v2/clients/qr_code/generate/`,
  },

  delhiveryB2b: {
    baseUrl: delhiveryB2bBase,

    /** Login → returns Bearer token (24h expiry) */
    login:
      process.env.DELHIVERY_B2B_LOGIN_URL ||
      `${delhiveryB2bBase}/ums/login`,

    /** Logout → invalidates current token */
    logout:
      process.env.DELHIVERY_B2B_LOGOUT_URL ||
      `${delhiveryB2bBase}/ums/logout`,

    /** Pincode serviceability → GET /pincode-service/{pincode}?weight={kg} */
    pincodeServiceability:
      process.env.DELHIVERY_B2B_PINCODE_URL ||
      `${delhiveryB2bBase}/pincode-service`,

    /** TAT estimator → GET /tat/estimate?origin_pin=&destination_pin= */
    tatEstimate:
      process.env.DELHIVERY_B2B_TAT_URL ||
      `${delhiveryB2bBase}/tat/estimate`,

    /** Manifest (shipment creation) → POST multipart/form-data */
    manifest:
      process.env.DELHIVERY_B2B_MANIFEST_URL ||
      `${delhiveryB2bBase}/manifest`,

    /** LR tracking → GET /lrn/track?lrnum={lrn} */
    lrTrack:
      process.env.DELHIVERY_B2B_TRACK_URL ||
      `${delhiveryB2bBase}/lrn/track`,

    /** Pickup request create → POST /pickup_requests */
    pickupRequest:
      process.env.DELHIVERY_B2B_PICKUP_URL ||
      `${delhiveryB2bBase}/pickup_requests`,

    /** Last-mile delivery appointment → POST /v2/appointments/lm */
    appointment:
      process.env.DELHIVERY_B2B_APPOINTMENT_URL ||
      `${delhiveryB2bBase}/v2/appointments/lm`,
  },

  shipex: {
    baseUrl: shipexBase,

    /** Generate token endpoint */
    generateToken:
      process.env.SHIPEX_TOKEN_URL ||
      `${shipexBase}/v1/api/external/generateToken`,

    /** Pincode serviceability endpoint */
    serviceability:
      process.env.SHIPEX_SERVICEABILITY_URL ||
      `${shipexBase}/v1/api/external/pincodeServiceability`,

    /** Rate calculation endpoint */
    rateCalculate:
      process.env.SHIPEX_RATE_URL ||
      `${shipexBase}/v1/api/external/serviceableCourierServices/rate`,

    /** Create order endpoint */
    createOrder:
      process.env.SHIPEX_CREATE_ORDER_URL ||
      `${shipexBase}/v1/api/external/createOrder`,

    /** Track order endpoint */
    trackOrder:
      process.env.SHIPEX_TRACK_URL ||
      `${shipexBase}/v1/api/external/trackOrder`,

    /** Cancel order endpoint (POST with /{awb_number}) */
    cancelOrder:
      process.env.SHIPEX_CANCEL_URL ||
      `${shipexBase}/v1/api/external/cancelledOrder`,

    /** Register a pickup address / warehouse on ShipEx */
    createPickupAddress:
      process.env.SHIPEX_CREATE_PICKUP_URL ||
      `${shipexBase}/v1/api/external/createPickupAddress`,

    /** Book order with selected courier (step 2 after createOrder) */
    orderBooking:
      process.env.SHIPEX_ORDER_BOOKING_URL ||
      `${shipexBase}/v1/api/external/orderBooking`,

    /** NDR action endpoint (reattempt/RTO) */
    ndrAction:
      process.env.SHIPEX_NDR_ACTION_URL ||
      `${shipexBase}/v1/api/external/ndr/create`,

  },

  amazon: {
    baseUrl: amazonShippingBase,

    /** Login With Amazon token exchange endpoint */
    token:
      process.env.AMAZON_LWA_TOKEN_URL ||
      "https://api.amazon.com/auth/o2/token",

    /** Returns eligible Amazon Shipping service offerings */
    rates:
      process.env.AMAZON_SHIPPING_RATES_URL ||
      `${amazonShippingBase}/shipping/v2/shipments/rates`,

    /** Purchases a selected rate and returns shipment/document details */
    purchaseShipment:
      process.env.AMAZON_SHIPPING_PURCHASE_URL ||
      `${amazonShippingBase}/shipping/v2/shipments`,

    /** Smart purchase/one-click shipment creation */
    oneClickShipment:
      process.env.AMAZON_SHIPPING_ONE_CLICK_URL ||
      `${amazonShippingBase}/shipping/v2/oneClickShipment`,

    /** Tracking endpoint; query params: trackingId, carrierId */
    tracking:
      process.env.AMAZON_SHIPPING_TRACKING_URL ||
      `${amazonShippingBase}/shipping/v2/tracking`,

    /** Shipment documents endpoint base: /shipping/v2/shipments/{shipmentId}/documents */
    documents:
      process.env.AMAZON_SHIPPING_DOCUMENTS_URL ||
      `${amazonShippingBase}/shipping/v2/shipments`,

    /** Cancellation endpoint base: /shipping/v2/shipments/{shipmentId}/cancel */
    cancelShipment:
      process.env.AMAZON_SHIPPING_CANCEL_URL ||
      `${amazonShippingBase}/shipping/v2/shipments`,

    /** UK access-point lookup endpoint */
    accessPoints:
      process.env.AMAZON_SHIPPING_ACCESS_POINTS_URL ||
      `${amazonShippingBase}/shipping/v2/accessPoints`,

    /** India NDR feedback endpoint */
    ndrFeedback:
      process.env.AMAZON_SHIPPING_NDR_FEEDBACK_URL ||
      `${amazonShippingBase}/shipping/v2/ndrFeedback`,

    /** Additional input schema for rates that require extra purchase inputs */
    additionalInputs:
      process.env.AMAZON_SHIPPING_ADDITIONAL_INPUTS_URL ||
      `${amazonShippingBase}/shipping/v2/shipments/additionalInputs/schema`,
  },

  fship: {
    baseUrl: fshipBase,

    /** Fetch the courier list enabled for the Fship account */
    getAllCourier:
      process.env.FSHIP_GET_ALL_COURIER_URL ||
      `${fshipBase}/api/getallcourier`,

    /** Register pickup/return warehouse */
    addWarehouse:
      process.env.FSHIP_ADD_WAREHOUSE_URL ||
      `${fshipBase}/api/addwarehouse`,

    /** Update pickup/return warehouse */
    updateWarehouse:
      process.env.FSHIP_UPDATE_WAREHOUSE_URL ||
      `${fshipBase}/api/updatewarehouse`,

    /** Create one or more forward orders */
    bulkForwardOrder:
      process.env.FSHIP_BULK_FORWARD_ORDER_URL ||
      `${fshipBase}/api/bulkforwardorder`,
  },
} as const;
