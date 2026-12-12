
import { useEffect, useMemo, useState } from "react";
import { useProducts } from "../context/ProductContext";

const money = (amount) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;

const getBalance = (bill) =>
  Math.max(
    0,
    Number(
      bill.balanceDue ??
        bill.balance ??
        Number(bill.grandTotal || 0) -
          Number(bill.paidAmount || 0)
    )
  );

const inputClass =
  "w-full min-h-[46px] rounded-xl border border-[#E5DDC9] bg-[#FFFEFA] px-4 py-3 text-sm font-medium text-[#183B2B] outline-none focus:border-[#D6A21E] focus:ring-2 focus:ring-[#D6A21E]/20";

function CustomerDues() {
  const { sales = [], addPayment } = useProducts();

  const [search, setSearch] = useState("");
  const [expandedCustomer, setExpandedCustomer] = useState(null);
  const [paymentAmounts, setPaymentAmounts] = useState({});
  const [paymentNotes, setPaymentNotes] = useState({});
  const [messages, setMessages] = useState({});
  const [savingPayments, setSavingPayments] = useState({});
  const [printRequest, setPrintRequest] = useState(null);

  // Print after the selected bill/report has rendered in the hidden print layout.
  useEffect(() => {
    if (!printRequest) return;

    window.print();
    setPrintRequest(null);
  }, [printRequest]);

  // PENDING BILLS - DISPLAY EACH BILL AS A SEPARATE CARD.
  // Payment handling and API calls remain unchanged.
  const customers = useMemo(() => {
    return sales
      .map((bill, index) => {
        const due = getBalance(bill);

        // Fully paid bills must not appear in Customer Dues.
        if (due <= 0) return null;

        const name = bill.customerName?.trim() || "Walk-in Customer";
        const mobile = bill.customerMobile?.trim() || "";
        const billKey =
          bill.id ?? bill._id ?? bill.billNumber ?? `pending-bill-${index}`;

        return {
          key: String(billKey),
          name,
          mobile,
          bills: [bill],
          totalBill: Number(bill.grandTotal || 0),
          totalPaid: Number(bill.paidAmount || 0),
          totalDue: due,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.totalDue - a.totalDue);
  }, [sales]);

  // Keep the customer count accurate even though bills are displayed separately.
  const customersPendingCount = useMemo(() => {
    const uniqueCustomers = new Set();

    sales.forEach((bill) => {
      if (getBalance(bill) <= 0) return;

      const mobile = bill.customerMobile?.trim() || "";
      const name = bill.customerName?.trim() || "Walk-in Customer";
      uniqueCustomers.add(
        mobile ? `mobile-${mobile}` : `name-${name.toLowerCase()}`
      );
    });

    return uniqueCustomers.size;
  }, [sales]);

  const filteredCustomers = customers.filter((customer) => {
    const query = search.toLowerCase().trim();

    return (
      customer.name.toLowerCase().includes(query) ||
      customer.mobile.includes(query) ||
      customer.bills.some((bill) =>
        String(bill.billNumber || "")
          .toLowerCase()
          .includes(query)
      )
    );
  });

  const totalOutstanding = customers.reduce(
    (total, customer) => total + customer.totalDue,
    0
  );

  const totalPendingBills = sales.filter(
    (bill) => getBalance(bill) > 0
  ).length;

  const allPendingBills = useMemo(
    () =>
      sales
        .filter((bill) => getBalance(bill) > 0)
        .map((bill) => ({
          bill,
          customerName: bill.customerName?.trim() || "Walk-in Customer",
          customerMobile: bill.customerMobile?.trim() || "",
        })),
    [sales]
  );

  // RECORD PAYMENT - MONGODB API
  const handlePayment = async (bill) => {
    if (savingPayments[bill.id]) return;

    const amount = Number(paymentAmounts[bill.id]);
    const due = getBalance(bill);

    if (!amount || !Number.isFinite(amount) || amount <= 0) {
      setMessages((prev) => ({
        ...prev,
        [bill.id]: {
          success: false,
          text: "Please enter a valid payment amount.",
        },
      }));
      return;
    }

    if (amount > due) {
      setMessages((prev) => ({
        ...prev,
        [bill.id]: {
          success: false,
          text: "Payment cannot exceed the pending balance.",
        },
      }));
      return;
    }

    setSavingPayments((prev) => ({
      ...prev,
      [bill.id]: true,
    }));

    setMessages((prev) => ({
      ...prev,
      [bill.id]: null,
    }));

    try {
      const result = await addPayment({
        billId: bill.id,
        amount,
        note: paymentNotes[bill.id] || "",
      });

      setMessages((prev) => ({
        ...prev,
        [bill.id]: {
          success: result.success,
          text: result.message,
        },
      }));

      if (result.success) {
        setPaymentAmounts((prev) => ({
          ...prev,
          [bill.id]: "",
        }));

        setPaymentNotes((prev) => ({
          ...prev,
          [bill.id]: "",
        }));
      }
    } catch (error) {
      setMessages((prev) => ({
        ...prev,
        [bill.id]: {
          success: false,
          text: error.message || "Payment failed. Please try again.",
        },
      }));
    } finally {
      setSavingPayments((prev) => ({
        ...prev,
        [bill.id]: false,
      }));
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F5EB] p-3 sm:p-5 lg:p-7">
      {/* HEADER */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl bg-[#003B22] p-5 text-white shadow-lg sm:flex-row sm:items-center sm:p-7">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[3px] text-[#D6A21E]">
            SR Furniture
          </p>

          <h1 className="text-2xl font-bold sm:text-3xl">
            Customer Dues
          </h1>

          <p className="mt-1 text-sm text-white/70">
            Track pending balances and record customer payments
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-white/15 bg-white/10 px-5 py-3">
            <p className="text-sm text-white/70">
              Total Outstanding
            </p>

            <p className="text-2xl font-bold text-[#F1C75B]">
              {money(totalOutstanding)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPrintRequest({ type: "all", bills: allPendingBills })}
            disabled={allPendingBills.length === 0}
            className="rounded-xl bg-[#F1C75B] px-4 py-3 text-sm font-bold text-[#003B22] shadow transition hover:bg-[#ffda70] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Print Total
          </button>
        </div>
      </div>

      {/* SUMMARY CARDS */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard
          title="Customers Pending"
          value={customersPendingCount}
          color="green"
        />

        <SummaryCard
          title="Pending Bills"
          value={totalPendingBills}
          color="orange"
        />

        <SummaryCard
          title="Total Due Amount"
          value={money(totalOutstanding)}
          color="gold"
        />
      </div>

      {/* SEARCH */}
      <div className="mb-5 rounded-2xl border border-[#E9E0CC] bg-[#FFFEFA] p-4 shadow-sm sm:p-5">
        <label className="mb-2 block text-base font-bold text-[#003B22]">
          Search Customer
        </label>

        <input
          className={inputClass}
          placeholder="Search by customer name, mobile or bill number..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <p className="mt-2 text-xs text-[#817D70]">
          Showing {filteredCustomers.length} individual bills with outstanding balances
        </p>
      </div>

      {/* CUSTOMER LIST */}
      <div className="space-y-4">
        {filteredCustomers.length === 0 ? (
          <div className="rounded-2xl border border-[#E9E0CC] bg-[#FFFEFA] p-10 text-center shadow-sm">
            <div className="mb-3 text-4xl">✓</div>

            <h3 className="text-xl font-bold text-[#003B22]">
              No Pending Dues
            </h3>

            <p className="mt-2 text-sm text-[#817D70]">
              {search
                ? "No matching customers found."
                : "All customer bills are fully paid."}
            </p>
          </div>
        ) : (
          filteredCustomers.map((customer) => {
            const isExpanded =
              expandedCustomer === customer.key;

            return (
              <div
                key={customer.key}
                className="overflow-hidden rounded-2xl border border-[#E9E0CC] bg-[#FFFEFA] shadow-sm"
              >
                {/* CUSTOMER HEADER */}
                <button
                  type="button"
                  onClick={() =>
                    setExpandedCustomer(
                      isExpanded ? null : customer.key
                    )
                  }
                  className="flex w-full flex-col justify-between gap-4 p-4 text-left transition hover:bg-[#FCF9F0] sm:flex-row sm:items-center sm:p-5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#EAF2E9] text-lg font-bold text-[#003B22]">
                      {customer.name.charAt(0).toUpperCase()}
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-[#003B22]">
                        {customer.name}
                      </h3>

                      <p className="mt-1 text-sm text-[#817D70]">
                        {customer.mobile || "Mobile number not provided"}
                      </p>

                      <p className="mt-1 text-xs font-medium text-[#A8790B]">
                        1 pending bill
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="sm:text-right">
                      <p className="text-xs font-semibold uppercase text-[#817D70]">
                        Outstanding Balance
                      </p>

                      <p className="mt-1 text-xl font-bold text-[#B77912]">
                        {money(customer.totalDue)}
                      </p>
                    </div>

                    <span className="text-xl font-bold text-[#A8790B]">
                      {isExpanded ? "−" : "+"}
                    </span>
                  </div>
                </button>

                {/* CUSTOMER DETAILS */}
                {isExpanded && (
                  <div className="border-t border-[#E9E0CC] bg-[#FCFAF4] p-4 sm:p-5">
                    {/* CUSTOMER SUMMARY */}
                    <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <MiniCard
                        label="Total Bill Amount"
                        value={money(customer.totalBill)}
                      />

                      <MiniCard
                        label="Total Paid"
                        value={money(customer.totalPaid)}
                      />

                      <MiniCard
                        label="Remaining Due"
                        value={money(customer.totalDue)}
                      />
                    </div>

                    <h4 className="mb-3 text-lg font-bold text-[#003B22]">
                      Bill Details
                    </h4>

                    <div className="space-y-4">
                      {customer.bills
                        .filter((bill) => getBalance(bill) > 0)
                        .map((bill) => {
                          const due = getBalance(bill);
                          const payments = bill.payments || [];

                          return (
                            <div
                              key={bill.id}
                              className="rounded-xl border border-[#E9E0CC] bg-white p-4"
                            >
                              {/* BILL INFORMATION */}
                              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                                <div>
                                  <p className="text-base font-bold text-[#003B22]">
                                    {bill.billNumber || `Bill #${bill.id}`}
                                  </p>

                                  <p className="mt-1 text-xs text-[#817D70]">
                                    {bill.date
                                      ? new Date(
                                          bill.date
                                        ).toLocaleDateString("en-IN", {
                                          day: "2-digit",
                                          month: "short",
                                          year: "numeric",
                                        })
                                      : "-"}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="w-fit rounded-full bg-orange-100 px-3 py-1 text-xs font-bold text-orange-700">
                                    {bill.paymentStatus || "Partial"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPrintRequest({
                                        type: "single",
                                        bills: [{
                                          bill,
                                          customerName: customer.name,
                                          customerMobile: customer.mobile,
                                        }],
                                      })
                                    }
                                    className="rounded-lg border border-[#D6A21E] bg-[#FFF8E5] px-3 py-2 text-xs font-bold text-[#805D08] transition hover:bg-[#FCECC1]"
                                  >
                                    Print Bill
                                  </button>
                                </div>
                              </div>

                              {/* BILL AMOUNTS */}
                              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <MiniCard
                                  label="Bill Total"
                                  value={money(bill.grandTotal)}
                                />

                                <MiniCard
                                  label="Paid"
                                  value={money(bill.paidAmount)}
                                />

                                <MiniCard
                                  label="Balance"
                                  value={money(due)}
                                />
                              </div>

                              {/* ADD PAYMENT */}
                              <div className="mt-5 rounded-xl border border-[#E9E0CC] bg-[#F8F5EB] p-4">
                                <h5 className="mb-3 text-base font-bold text-[#003B22]">
                                  Record New Payment
                                </h5>

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className="mb-2 block text-sm font-semibold text-[#514D42]">
                                      Payment Amount
                                    </label>

                                    <input
                                      type="number"
                                      min="1"
                                      max={due}
                                      className={inputClass}
                                      placeholder="Enter amount"
                                      value={
                                        paymentAmounts[bill.id] ?? ""
                                      }
                                      onChange={(e) =>
                                        setPaymentAmounts((prev) => ({
                                          ...prev,
                                          [bill.id]: e.target.value,
                                        }))
                                      }
                                    />

                                    <p className="mt-1 text-xs text-[#817D70]">
                                      Maximum: {money(due)}
                                    </p>
                                  </div>

                                  <div>
                                    <label className="mb-2 block text-sm font-semibold text-[#514D42]">
                                      Payment Note
                                    </label>

                                    <input
                                      className={inputClass}
                                      placeholder="Cash / UPI / Bank..."
                                      value={
                                        paymentNotes[bill.id] || ""
                                      }
                                      onChange={(e) =>
                                        setPaymentNotes((prev) => ({
                                          ...prev,
                                          [bill.id]: e.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                </div>

                                {messages[bill.id] && (
                                  <p
                                    className={`mt-3 text-sm font-semibold ${
                                      messages[bill.id].success
                                        ? "text-green-700"
                                        : "text-red-600"
                                    }`}
                                  >
                                    {messages[bill.id].text}
                                  </p>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handlePayment(bill)}
                                  disabled={savingPayments[bill.id]}
                                  className="mt-4 w-full rounded-xl bg-[#003B22] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#075332] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                                >
                                  {savingPayments[bill.id]
                                    ? "Saving Payment..."
                                    : "Record Payment"}
                                </button>
                              </div>

                              {/* PAYMENT HISTORY */}
                              <div className="mt-5">
                                <h5 className="mb-3 text-base font-bold text-[#003B22]">
                                  Payment History
                                </h5>

                                {payments.length === 0 ? (
                                  <p className="rounded-lg bg-[#F8F5EB] p-3 text-sm text-[#817D70]">
                                    No payment history available for this bill.
                                  </p>
                                ) : (
                                  <div className="space-y-2">
                                    {payments.map((payment, index) => (
                                      <div
                                        key={payment.id || index}
                                        className="flex flex-col justify-between gap-2 rounded-lg border border-[#E9E0CC] bg-white p-3 sm:flex-row sm:items-center"
                                      >
                                        <div>
                                          <p className="text-sm font-bold text-[#17643B]">
                                            {payment.note || "Payment"}
                                          </p>

                                          <p className="mt-1 text-xs text-[#817D70]">
                                            {payment.date
                                              ? new Date(
                                                  payment.date
                                                ).toLocaleString("en-IN")
                                              : "-"}
                                          </p>
                                        </div>

                                        <p className="text-base font-bold text-[#17643B]">
                                          + {money(payment.amount)}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* PRINT LAYOUT: individual bill or all pending bills with one final total. */}
      <style>{`
        .customer-dues-print { display: none; }
        @media print {
          @page { size: A4 portrait; margin: 12mm; }
          body { background: #fff !important; }
          body * { visibility: hidden !important; }
          .customer-dues-print,
          .customer-dues-print * { visibility: visible !important; }
          .customer-dues-print {
            display: block !important;
            position: absolute;
            inset: 0;
            width: 100%;
            color: #111 !important;
            background: #fff !important;
            font-family: Arial, sans-serif;
          }
          .customer-dues-print table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 16px;
            font-size: 10pt;
          }
          .customer-dues-print th,
          .customer-dues-print td {
            border: 1px solid #555;
            padding: 7px;
            text-align: left;
          }
          .customer-dues-print th { background: #eee !important; }
          .customer-dues-print .print-total {
            margin-top: 14px;
            padding: 12px;
            border: 2px solid #222;
            text-align: right;
            font-size: 14pt;
            font-weight: bold;
          }
          .customer-dues-print tr { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>

      {printRequest && (
        <div className="customer-dues-print">
          <h1 style={{ textAlign: "center", marginBottom: 4 }}>SR FURNITURE</h1>
          <h2 style={{ textAlign: "center", marginTop: 0 }}>
            {printRequest.type === "single" ? "Customer Bill Details" : "Customer Dues - Pending Bills"}
          </h2>
          <p>
            Printed: {new Date().toLocaleDateString("en-IN")}
            {" | "}Bills: {printRequest.bills.length}
          </p>
          <table>
            <thead>
              <tr>
                <th>Bill No.</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Mobile</th>
                <th>Bill Amount</th>
                <th>Paid</th>
                <th>Balance Due</th>
              </tr>
            </thead>
            <tbody>
              {printRequest.bills.map(({ bill, customerName, customerMobile }, index) => (
                <tr key={bill.id || bill._id || bill.billNumber || index}>
                  <td>{bill.billNumber || `Bill #${bill.id || bill._id || "-"}`}</td>
                  <td>
                    {bill.date
                      ? new Date(bill.date).toLocaleDateString("en-IN")
                      : "-"}
                  </td>
                  <td>{customerName}</td>
                  <td>{customerMobile || "-"}</td>
                  <td>{money(bill.grandTotal)}</td>
                  <td>{money(bill.paidAmount)}</td>
                  <td>{money(getBalance(bill))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="print-total">
            Total Outstanding: {money(
              printRequest.bills.reduce(
                (sum, item) => sum + getBalance(item.bill),
                0
              )
            )}
          </div>
          {printRequest.type === "single" && printRequest.bills[0]?.bill?.payments?.length > 0 && (
            <>
              <h3 style={{ marginTop: 24 }}>Payment History</h3>
              <table>
                <thead>
                  <tr><th>Date</th><th>Note</th><th>Amount</th></tr>
                </thead>
                <tbody>
                  {printRequest.bills[0].bill.payments.map((payment, index) => (
                    <tr key={payment.id || index}>
                      <td>{payment.date ? new Date(payment.date).toLocaleString("en-IN") : "-"}</td>
                      <td>{payment.note || "Payment"}</td>
                      <td>{money(payment.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ title, value, color }) {
  const colors = {
    green: "border-green-200 bg-green-50 text-green-800",
    orange: "border-orange-200 bg-orange-50 text-orange-800",
    gold: "border-[#EAD9A8] bg-[#FFF8E5] text-[#9A7010]",
  };

  return (
    <div className={`rounded-2xl border p-5 shadow-sm ${colors[color]}`}>
      <p className="text-sm font-semibold opacity-80">{title}</p>

      <p className="mt-2 text-2xl font-bold">{value}</p>
    </div>
  );
}

function MiniCard({ label, value }) {
  return (
    <div className="rounded-lg border border-[#E9E0CC] bg-white p-3">
      <p className="text-xs font-semibold text-[#817D70]">
        {label}
      </p>

      <p className="mt-1 text-base font-bold text-[#003B22]">
        {value}
      </p>
    </div>
  );
}

export default CustomerDues;
