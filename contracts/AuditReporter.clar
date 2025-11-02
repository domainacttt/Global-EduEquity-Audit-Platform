;; AuditReporter.clar

(define-constant ERR-NOT-AUTHORIZED u300)
(define-constant ERR-INVALID-REGION u301)
(define-constant ERR-INVALID-METRIC u302)
(define-constant ERR-INVALID-CATEGORY u303)
(define-constant ERR-REPORT-EXISTS u304)
(define-constant ERR-REPORT-NOT-FOUND u305)
(define-constant ERR-INVALID-THRESHOLD u306)
(define-constant ERR-INVALID-DESCRIPTION u307)
(define-constant ERR-INVALID-TIMESTAMP u308)
(define-constant ERR-AGGREGATOR-NOT-SET u309)
(define-constant ERR-DIVISION-BY-ZERO u310)
(define-constant ERR-INSUFFICIENT-DATA u311)
(define-constant ERR-INVALID-REGION-LENGTH u312)
(define-constant ERR-INVALID-METRIC-LENGTH u313)
(define-constant ERR-INVALID-CATEGORY-LENGTH u314)

(define-data-var aggregator-contract (optional principal) none)
(define-data-var report-fee uint u200)
(define-data-var min-submissions-per-report uint u5)
(define-data-var next-report-id uint u0)

(define-map reports
  { report-id: uint }
  {
    title: (string-utf8 120),
    description: (string-utf8 500),
    region: (optional (string-ascii 50)),
    metric-type: (string-ascii 30),
    category: (optional (string-ascii 50)),
    threshold: uint,
    actual-value: uint,
    status: (string-ascii 20),
    timestamp: uint,
    creator: principal,
    verified: bool
  }
)

(define-map report-nonce principal uint)

(define-read-only (get-report (report-id uint))
  (map-get? reports { report-id: report-id })
)

(define-read-only (get-report-nonce (creator principal))
  (default-to u0 (map-get? report-nonce creator))
)

(define-read-only (get-aggregator)
  (var-get aggregator-contract)
)

(define-private (validate-title (title (string-utf8 120)))
  (if (and (> (len title) u0) (<= (len title) u120))
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-description (desc (string-utf8 500)))
  (if (<= (len desc) u500)
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-region-opt (region (optional (string-ascii 50))))
  (match region r
    (if (and (> (len r) u0) (<= (len r) u50)) (ok true) (err ERR-INVALID-REGION-LENGTH))
    (ok true)
  )
)

(define-private (validate-metric (metric (string-ascii 30)))
  (if (and (> (len metric) u0) (<= (len metric) u30))
      (ok true)
      (err ERR-INVALID-METRIC-LENGTH))
)

(define-private (validate-category-opt (cat (optional (string-ascii 50))))
  (match cat c
    (if (and (> (len c) u0) (<= (len c) u50)) (ok true) (err ERR-INVALID-CATEGORY-LENGTH))
    (ok true)
  )
)

(define-private (validate-threshold (threshold uint))
  (if (<= threshold u1000)
      (ok true)
      (err ERR-INVALID-THRESHOLD))
)

(define-public (set-aggregator-contract (contract principal))
  (let ((current (var-get aggregator-contract)))
    (asserts! (is-none current) (err ERR-NOT-AUTHORIZED))
    (var-set aggregator-contract (some contract))
    (ok true)
  )
)

(define-public (set-report-fee (fee uint))
  (begin
    (asserts! (is-some (var-get aggregator-contract)) (err ERR-AGGREGATOR-NOT-SET))
    (asserts! (is-eq contract-caller (unwrap! (var-get aggregator-contract) (err ERR-AGGREGATOR-NOT-SET))) (err ERR-NOT-AUTHORIZED))
    (var-set report-fee fee)
    (ok true)
  )
)

(define-public (create-report
  (title (string-utf8 120))
  (description (string-utf8 500))
  (region (optional (string-ascii 50)))
  (metric-type (string-ascii 30))
  (category (optional (string-ascii 50)))
  (threshold uint)
)
  (let (
        (report-id (var-get next-report-id))
        (aggregator (var-get aggregator-contract))
        (nonce-key tx-sender)
        (current-nonce (get-report-nonce tx-sender))
      )
    (try! (validate-title title))
    (try! (validate-description description))
    (try! (validate-region-opt region))
    (try! (validate-metric metric-type))
    (try! (validate-category-opt category))
    (try! (validate-threshold threshold))
    (asserts! (is-some aggregator) (err ERR-AGGREGATOR-NOT-SET))
    (try! (stx-transfer? (var-get report-fee) tx-sender (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET))))
    (let ((avg-result (match region
                        r (contract-call? (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET)) calculate-regional-average r metric-type)
                        (contract-call? (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET)) calculate-global-total metric-type))))
      (match avg-result
        avg
          (let ((count (match region
                         r (default-to u0 (get submission-count (try! (contract-call? (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET)) get-regional-metric r metric-type))))
                         (get submission-count (try! (contract-call? (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET)) get-global-total metric-type))))))
            (asserts! (>= count (var-get min-submissions-per-report)) (err ERR-INSUFFICIENT-DATA))
            (map-set reports { report-id: report-id }
              {
                title: title,
                description: description,
                region: region,
                metric-type: metric-type,
                category: category,
                threshold: threshold,
                actual-value: avg,
                status: (if (>= avg threshold) "passed" "failed"),
                timestamp: block-height,
                creator: tx-sender,
                verified: true
              }
            )
            (map-set report-nonce nonce-key (+ current-nonce u1))
            (var-set next-report-id (+ report-id u1))
            (print { event: "report-created", id: report-id, status: (if (>= avg threshold) "passed" "failed") })
            (ok report-id)
          )
        (err ERR-INSUFFICIENT-DATA)
      )
    )
  )
)

(define-read-only (get-report-count)
  (ok (var-get next-report-id))
)