;; DataSubmission.clar

(define-constant ERR-NOT-AUTHORIZED u200)
(define-constant ERR-INVALID-HASH u201)
(define-constant ERR-INVALID-METRIC-TYPE u202)
(define-constant ERR-INVALID-REGION u203)
(define-constant ERR-SUBMISSION-EXISTS u204)
(define-constant ERR-INVALID-VALUE u205)
(define-constant ERR-INVALID-WEIGHT u206)
(define-constant ERR-SUBMISSION-CLOSED u207)
(define-constant ERR-INVALID-TIMESTAMP u208)
(define-constant ERR-HASH-MISMATCH u209)
(define-constant ERR-INVALID-REGION-LENGTH u210)
(define-constant ERR-INVALID-METRIC-LENGTH u211)
(define-constant ERR-VALUE-OUT-OF-BOUNDS u212)
(define-constant ERR-WEIGHT-OUT-OF-BOUNDS u213)
(define-constant ERR-INVALID-STATUS u214)
(define-constant ERR-AGGREGATOR-NOT-SET u215)

(define-data-var aggregator-contract (optional principal) none)
(define-data-var submission-fee uint u100)
(define-data-var submission-enabled bool true)
(define-data-var max-submissions-per-region uint u1000)

(define-map submissions
  { submission-id: uint }
  {
    region: (string-ascii 50),
    metric-type: (string-ascii 30),
    data-hash: (buff 32),
    value: uint,
    weight: uint,
    timestamp: uint,
    submitter: principal,
    verified: bool
  }
)

(define-map submission-nonce
  { region: (string-ascii 50), metric-type: (string-ascii 30) }
  uint
)

(define-data-var next-submission-id uint u0)

(define-read-only (get-submission (submission-id uint))
  (map-get? submissions { submission-id: submission-id })
)

(define-read-only (get-nonce (region (string-ascii 50)) (metric-type (string-ascii 30)))
  (default-to u0 (map-get? submission-nonce { region: region, metric-type: metric-type }))
)

(define-read-only (get-aggregator-contract)
  (var-get aggregator-contract)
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

(define-private (validate-hash (hash (buff 32)))
  (if (> (len hash) u0)
      (ok true)
      (err ERR-INVALID-HASH))
)

(define-private (validate-value (value uint))
  (if (and (>= value u0) (<= value u1000))
      (ok true)
      (err ERR-VALUE-OUT-OF-BOUNDS))
)

(define-private (validate-weight (weight uint))
  (if (and (> weight u0) (<= weight u100))
      (ok true)
      (err ERR-WEIGHT-OUT-OF-BOUNDS))
)

(define-public (set-aggregator-contract (contract principal))
  (let ((current (var-get aggregator-contract)))
    (asserts! (is-none current) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq contract tx-sender)) (err ERR-NOT-AUTHORIZED))
    (var-set aggregator-contract (some contract))
    (ok true)
  )
)

(define-public (set-submission-fee (fee uint))
  (begin
    (asserts! (is-some (var-get aggregator-contract)) (err ERR-AGGREGATOR-NOT-SET))
    (asserts! (is-eq contract-caller (unwrap! (var-get aggregator-contract) (err ERR-AGGREGATOR-NOT-SET))) (err ERR-NOT-AUTHORIZED))
    (var-set submission-fee fee)
    (ok true)
  )
)

(define-public (toggle-submission-enabled)
  (begin
    (asserts! (is-some (var-get aggregator-contract)) (err ERR-AGGREGATOR-NOT-SET))
    (asserts! (is-eq contract-caller (unwrap! (var-get aggregator-contract) (err ERR-AGGREGATOR-NOT-SET))) (err ERR-NOT-AUTHORIZED))
    (var-set submission-enabled (not (var-get submission-enabled)))
    (ok (var-get submission-enabled))
  )
)

(define-public (submit-data
  (region (string-ascii 50))
  (metric-type (string-ascii 30))
  (data-hash (buff 32))
  (value uint)
  (weight uint)
)
  (let (
        (submission-id (var-get next-submission-id))
        (nonce-key { region: region, metric-type: metric-type })
        (current-nonce (get-nonce region metric-type))
        (aggregator (var-get aggregator-contract))
      )
    (asserts! (var-get submission-enabled) (err ERR-SUBMISSION-CLOSED))
    (try! (validate-region region))
    (try! (validate-metric-type metric-type))
    (try! (validate-hash data-hash))
    (try! (validate-value value))
    (try! (validate-weight weight))
    (asserts! (< current-nonce (var-get max-submissions-per-region)) (err ERR-SUBMISSION-EXISTS))
    (asserts! (is-some aggregator) (err ERR-AGGREGATOR-NOT-SET))
    (try! (stx-transfer? (var-get submission-fee) tx-sender (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET))))
    (map-set submissions { submission-id: submission-id }
      {
        region: region,
        metric-type: metric-type,
        data-hash: data-hash,
        value: value,
        weight: weight,
        timestamp: block-height,
        submitter: tx-sender,
        verified: false
      }
    )
    (map-set submission-nonce nonce-key (+ current-nonce u1))
    (var-set next-submission-id (+ submission-id u1))
    (try! (contract-call? (unwrap! aggregator (err ERR-AGGREGATOR-NOT-SET)) add-metric region metric-type value weight))
    (map-set submissions { submission-id: submission-id } (merge (unwrap-panic (map-get? submissions { submission-id: submission-id })) { verified: true }))
    (print { event: "data-submitted", id: submission-id, region: region, metric: metric-type })
    (ok submission-id)
  )
)

(define-public (verify-submission (submission-id uint) (expected-hash (buff 32)))
  (let ((submission (map-get? submissions { submission-id: submission-id })))
    (match submission s
      (begin
        (asserts! (not (get verified s)) (err ERR-SUBMISSION-CLOSED))
        (asserts! (is-eq (get data-hash s) expected-hash) (err ERR-HASH-MISMATCH))
        (map-set submissions { submission-id: submission-id } (merge s { verified: true }))
        (ok true)
      )
      (err ERR-NOT-AUTHORIZED)
    )
  )
)

(define-read-only (get-submission-count)
  (ok (var-get next-submission-id))
)