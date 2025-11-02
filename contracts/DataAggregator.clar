(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-REGION u101)
(define-constant ERR-INVALID-METRIC-TYPE u102)
(define-constant ERR-INVALID-VALUE u103)
(define-constant ERR-INVALID-AGGREGATION-TYPE u104)
(define-constant ERR-DIVISION-BY-ZERO u105)
(define-constant ERR-METRIC-NOT-FOUND u106)
(define-constant ERR-INVALID-TIMESTAMP u107)
(define-constant ERR-AGGREGATION-ALREADY-EXISTS u108)
(define-constant ERR-INVALID-WEIGHT u109)
(define-constant ERR-INVALID-THRESHOLD u110)
(define-constant ERR-OVERFLOW u111)
(define-constant ERR-INVALID-REGION-LENGTH u112)
(define-constant ERR-INVALID-METRIC-LENGTH u113)
(define-constant ERR-INVALID-PERCENTILE u114)
(define-constant ERR-INVALID-CATEGORY u115)
(define-constant ERR-INVALID-UPDATE-PARAM u116)
(define-constant ERR-MAX-REGIONS-EXCEEDED u117)
(define-constant ERR-INVALID-STATUS u118)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u119)

(define-data-var next-aggregation-id uint u0)
(define-data-var max-regions uint u500)
(define-data-var aggregation-fee uint u500)
(define-data-var authority-contract (optional principal) none)
(define-data-var global-status bool true)

(define-map regional-metrics
  { region: (string-ascii 50), metric-type: (string-ascii 30) }
  { total-value: uint, submission-count: uint, last-update: uint, weighted-sum: uint, weight-count: uint }
)

(define-map global-totals
  { metric-type: (string-ascii 30) }
  { total-value: uint, submission-count: uint, last-update: uint, min-value: uint, max-value: uint }
)

(define-map aggregations
  uint
  {
    agg-type: (string-ascii 30),
    threshold: uint,
    timestamp: uint,
    creator: principal,
    status: bool
  }
)

(define-map aggregation-metrics
  { agg-id: uint, metric-type: (string-ascii 30) }
  { value: uint, count: uint }
)

(define-map regions-by-category
  { category: (string-ascii 50) }
  (list 100 (string-ascii 50))
)

(define-read-only (get-regional-metric (region (string-ascii 50)) (metric-type (string-ascii 30)))
  (map-get? regional-metrics { region: region, metric-type: metric-type })
)

(define-read-only (get-global-total (metric-type (string-ascii 30)))
  (map-get? global-totals { metric-type: metric-type })
)

(define-read-only (get-aggregation (id uint))
  (map-get? aggregations id)
)

(define-read-only (get-aggregation-metric (agg-id uint) (metric-type (string-ascii 30)))
  (map-get? aggregation-metrics { agg-id: agg-id, metric-type: metric-type })
)

(define-read-only (get-regions-by-category (category (string-ascii 50)))
  (map-get? regions-by-category { category: category })
)

(define-private (validate-region (region (string-ascii 50)))
  (if (and (> (len region) u0) (<= (len region) u50))
      (ok true)
      (err ERR-INVALID-REGION-LENGTH))
)

(define-private (validate-metric-type (metric-type (string-ascii 30)))
  (if (and (> (len metric-type) u0) (<= (len metric-type) u30))
      (ok true)
      (err ERR-INVALID-METRIC-LENGTH))
)

(define-private (validate-value (value uint))
  (if (> value u0)
      (ok true)
      (err ERR-INVALID-VALUE))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-threshold (threshold uint))
  (if (<= threshold u100)
      (ok true)
      (err ERR-INVALID-THRESHOLD))
)

(define-private (validate-category (category (string-ascii 50)))
  (if (and (> (len category) u0) (<= (len category) u50))
      (ok true)
      (err ERR-INVALID-CATEGORY))
)

(define-private (validate-agg-type (agg-type (string-ascii 30)))
  (if (or (is-eq agg-type "average") (is-eq agg-type "sum") (is-eq agg-type "weighted"))
      (ok true)
      (err ERR-INVALID-AGGREGATION-TYPE))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-NOT-AUTHORIZED))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-regions (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-regions new-max)
    (ok true)
  )
)

(define-public (set-aggregation-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set aggregation-fee new-fee)
    (ok true)
  )
)

(define-public (toggle-global-status)
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set global-status (not (var-get global-status)))
    (ok (var-get global-status))
  )
)

(define-public (add-metric (region (string-ascii 50)) (metric-type (string-ascii 30)) (value uint) (weight uint))
  (let (
        (authority (var-get authority-contract))
        (reg-key { region: region, metric-type: metric-type })
        (glob-key { metric-type: metric-type })
        (current-reg (default-to { total-value: u0, submission-count: u0, last-update: u0, weighted-sum: u0, weight-count: u0 } (map-get? regional-metrics reg-key)))
        (current-glob (default-to { total-value: u0, submission-count: u0, last-update: u0, min-value: u999999999, max-value: u0 } (map-get? global-totals glob-key)))
        (new-reg-total (+ (get total-value current-reg) value))
        (new-reg-count (+ (get submission-count current-reg) u1))
        (new-weighted-sum (+ (get weighted-sum current-reg) (* value weight)))
        (new-weight-count (+ (get weight-count current-reg) weight))
        (new-glob-total (+ (get total-value current-glob) value))
        (new-glob-count (+ (get submission-count current-glob) u1))
        (new-min (if (< value (get min-value current-glob)) value (get min-value current-glob)))
        (new-max (if (> value (get max-value current-glob)) value (get max-value current-glob)))
      )
    (asserts! (var-get global-status) (err ERR-INVALID-STATUS))
    (try! (validate-region region))
    (try! (validate-metric-type metric-type))
    (try! (validate-value value))
    (asserts! (> weight u0) (err ERR-INVALID-WEIGHT))
    (asserts! (is-some authority) (err ERR-AUTHORITY-NOT-VERIFIED))
    (try! (stx-transfer? (var-get aggregation-fee) tx-sender (unwrap! authority (err ERR-AUTHORITY-NOT-VERIFIED))))
    (map-set regional-metrics reg-key
      { total-value: new-reg-total, submission-count: new-reg-count, last-update: block-height, weighted-sum: new-weighted-sum, weight-count: new-weight-count }
    )
    (map-set global-totals glob-key
      { total-value: new-glob-total, submission-count: new-glob-count, last-update: block-height, min-value: new-min, max-value: new-max }
    )
    (print { event: "metric-added", region: region, metric-type: metric-type, value: value })
    (ok true)
  )
)

(define-public (create-aggregation (agg-type (string-ascii 30)) (threshold uint))
  (let (
        (next-id (var-get next-aggregation-id))
        (authority (var-get authority-contract))
      )
    (asserts! (< next-id (var-get max-regions)) (err ERR-MAX-REGIONS-EXCEEDED))
    (try! (validate-agg-type agg-type))
    (try! (validate-threshold threshold))
    (asserts! (is-some authority) (err ERR-AUTHORITY-NOT-VERIFIED))
    (map-set aggregations next-id
      { agg-type: agg-type, threshold: threshold, timestamp: block-height, creator: tx-sender, status: true }
    )
    (var-set next-aggregation-id (+ next-id u1))
    (print { event: "aggregation-created", id: next-id })
    (ok next-id)
  )
)

(define-public (update-aggregation-metric (agg-id uint) (metric-type (string-ascii 30)) (value uint))
  (let (
        (agg (map-get? aggregations agg-id))
        (met-key { agg-id: agg-id, metric-type: metric-type })
        (current-met (default-to { value: u0, count: u0 } (map-get? aggregation-metrics met-key)))
        (new-value (+ (get value current-met) value))
        (new-count (+ (get count current-met) u1))
      )
    (match agg a
      (begin
        (asserts! (is-eq (get creator a) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-metric-type metric-type))
        (try! (validate-value value))
        (map-set aggregation-metrics met-key { value: new-value, count: new-count })
        (print { event: "aggregation-metric-updated", agg-id: agg-id, metric-type: metric-type })
        (ok true)
      )
      (err ERR-METRIC-NOT-FOUND)
    )
  )
)

(define-public (add-region-to-category (category (string-ascii 50)) (region (string-ascii 50)))
  (let (
        (current-regions (default-to (list ) (map-get? regions-by-category { category: category })))
        (new-regions (unwrap! (as-max-len? (append current-regions region) u100) (err ERR-OVERFLOW)))
      )
    (try! (validate-category category))
    (try! (validate-region region))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (map-set regions-by-category { category: category } new-regions)
    (ok true)
  )
)

(define-read-only (calculate-regional-average (region (string-ascii 50)) (metric-type (string-ascii 30)))
  (let (
        (reg (map-get? regional-metrics { region: region, metric-type: metric-type }))
      )
    (match reg r
      (if (> (get submission-count r) u0)
          (ok (/ (get total-value r) (get submission-count r)))
          (err ERR-DIVISION-BY-ZERO)
      )
      (err ERR-METRIC-NOT-FOUND)
    )
  )
)

(define-read-only (calculate-global-range (metric-type (string-ascii 30)))
  (let (
        (glob (map-get? global-totals { metric-type: metric-type }))
      )
    (match glob g
      { min: (get min-value g), max: (get max-value g) }
      (err ERR-METRIC-NOT-FOUND)
    )
  )
)

(define-read-only (get-aggregation-count)
  (ok (var-get next-aggregation-id))
)