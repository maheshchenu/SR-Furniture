
const mongoose = require("mongoose");
const Sale = require("../models/Sale");
const Product = require("../models/Product");

// GET ALL SALES
const getSales = async (req, res) => {
  try {
    const sales = await Sale.find().sort({ date: -1, createdAt: -1 });

    res.status(200).json({
      success: true,
      sales,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET SINGLE SALE
const getSaleById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID",
      });
    }

    const sale = await Sale.findById(id);

    if (!sale) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    res.status(200).json({
      success: true,
      sale,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// CREATE BILL
const createBill = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const {
      items,
      billNumber,
      date,
      customerName = "",
      customerMobile = "",
      discount = 0,
      paidAmount = 0,
      gstRate = 0,
      placeOfSupply = "Andhra Pradesh",
    } = req.body;

    // VALIDATE BILL NUMBER
    const manualBillNumber = String(billNumber || "").trim();

    if (!manualBillNumber) {
      return res.status(400).json({
        success: false,
        message: "Please enter a bill number",
      });
    }

    // VALIDATE BILL DATE
    if (
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid bill date",
      });
    }

    const billDate = new Date(`${date}T00:00:00.000Z`);

    if (
      Number.isNaN(billDate.getTime()) ||
      billDate.toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill date",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please add at least one product",
      });
    }

    const discountValue = Number(discount);
    const paidValue = Number(paidAmount);
    const gstValue = Number(gstRate);

    if (!Number.isFinite(gstValue) || gstValue < 0 || gstValue > 100) {
      return res.status(400).json({
        success: false,
        message: "GST rate must be between 0 and 100",
      });
    }

    if (
      !Number.isFinite(discountValue) ||
      !Number.isFinite(paidValue) ||
      discountValue < 0 ||
      paidValue < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid discount or paid amount",
      });
    }

    let createdSale;

    await session.withTransaction(async () => {
      // CHECK DUPLICATE BILL NUMBER
      const existingBill = await Sale.findOne({
        billNumber: manualBillNumber,
      }).session(session);

      if (existingBill) {
        throw new Error(
          "This bill number already exists. Please enter a unique bill number."
        );
      }

      let subtotal = 0;
      let totalItems = 0;
      let totalProfit = 0;
      const billItems = [];

      for (const item of items) {
        const {
          productId,
          variantId,
          quantity,
          sellingPrice,
        } = item;

        if (
          !mongoose.Types.ObjectId.isValid(productId) ||
          !Number.isInteger(Number(quantity)) ||
          Number(quantity) <= 0
        ) {
          throw new Error("Invalid product or quantity");
        }

        const qty = Number(quantity);

        const product = await Product.findById(productId).session(session);

        if (!product) {
          throw new Error("Product not found");
        }

        let variant = null;
        let size = null;
        let availableStock = 0;
        let variantName = "";
        let sizeName = "";
        let color = "";
        let mrp = Number(product.mrp || 0);
        let purchasePrice = Number(product.purchasePrice || 0);

        if (product.sizes && product.sizes.length > 0) {
          const { sizeId } = item;

          if (!sizeId || !mongoose.Types.ObjectId.isValid(sizeId)) {
            throw new Error("Please select a valid Size/Type");
          }

          size = product.sizes.id(sizeId);

          if (!size) {
            throw new Error("Selected Size/Type not found");
          }

          availableStock = Number(size.quantity || 0);
          sizeName = size.sizeName || size.name || "";

          if (availableStock < qty) {
            throw new Error(
              `Insufficient stock for ${product.name} - ${sizeName}. Available: ${availableStock}`
            );
          }

          size.quantity -= qty;

          variantName = sizeName;
          mrp = Number(size.mrp ?? product.mrp ?? 0);
          purchasePrice = Number(
            size.purchasePrice ?? product.purchasePrice ?? 0
          );
        } else if (product.variants && product.variants.length > 0) {
          if (!variantId || !mongoose.Types.ObjectId.isValid(variantId)) {
            throw new Error("Please select a valid product variant");
          }

          variant = product.variants.id(variantId);

          if (!variant) {
            throw new Error("Selected variant not found");
          }

          availableStock = Number(variant.quantity || 0);

          if (availableStock < qty) {
            throw new Error(
              `Insufficient stock for ${product.name}. Available: ${availableStock}`
            );
          }

          variant.quantity -= qty;

          variantName = variant.name || "";
          color = variant.color || "";

          mrp = Number(variant.mrp ?? product.mrp ?? 0);
          purchasePrice = Number(
            variant.purchasePrice ?? product.purchasePrice ?? 0
          );
        } else {
          availableStock = Number(product.quantity || 0);

          if (availableStock < qty) {
            throw new Error(
              `Insufficient stock for ${product.name}. Available: ${availableStock}`
            );
          }

          product.quantity -= qty;
        }

        const price = Number(sellingPrice);

        // SELLING PRICE: ZERO IS ALLOWED
        if (!Number.isFinite(price) || price < 0) {
          throw new Error(
            `Invalid selling price for ${product.name}. Price cannot be negative.`
          );
        }

        const totalAmount = Number((price * qty).toFixed(2));
        const profit = Number(
          ((price - purchasePrice) * qty).toFixed(2)
        );

        subtotal += totalAmount;
        totalItems += qty;
        totalProfit += profit;

        billItems.push({
          productId: product._id,
          productName: product.name,
          category: product.category || "",
          sizeId: size?._id || null,
          sizeName,
          variantId: variant?._id || null,
          variantName,
          color,
          warranty: product.warranty || "",
          quantity: qty,
          mrp,
          purchasePrice,
          sellingPrice: price,
          totalAmount,
          profit,
          availableStock: Math.max(0, availableStock - qty),
        });

        await product.save({ session });
      }

      subtotal = Number(subtotal.toFixed(2));

      if (discountValue > subtotal) {
        throw new Error("Discount cannot be greater than subtotal");
      }

      const taxableAmount = Number(
        Math.max(0, subtotal - discountValue).toFixed(2)
      );

      const gstTotal = Number(
        (taxableAmount * gstValue / 100).toFixed(2)
      );

      const cgstAmount = Number((gstTotal / 2).toFixed(2));
      const sgstAmount = Number((gstTotal - cgstAmount).toFixed(2));

      const grandTotal = Number(
        (taxableAmount + gstTotal).toFixed(2)
      );

      // PAYMENT VALIDATION
      if (paidValue > grandTotal + 0.009) {
        throw new Error(
          "Paid amount cannot be greater than bill total"
        );
      }

      const balanceDue = Number(
        Math.max(0, grandTotal - paidValue).toFixed(2)
      );

      const newSale = new Sale({
        billNumber: manualBillNumber,
        customerName: String(customerName || "").trim(),
        customerMobile: String(customerMobile || "").trim(),
        items: billItems,
        totalItems,
        subtotal,
        discount: discountValue,
        grandTotal,
        paidAmount: paidValue,
        balanceDue,
        paymentStatus: balanceDue <= 0.009 ? "Paid" : "Partial",
        payments: [],
        gstRate: gstValue,
        taxableAmount,
        cgstAmount,
        sgstAmount,
        igstAmount: 0,
        placeOfSupply,
        totalProfit: Number(
          (totalProfit - discountValue).toFixed(2)
        ),
        date: billDate,
      });

      await newSale.save({ session });

      createdSale = newSale;
    });

    return res.status(201).json({
      success: true,
      message: "Bill created successfully",
      sale: createdSale,
    });

  } catch (error) {
    const statusCode =
      error.code === 11000 ? 409 : 400;

    return res.status(statusCode).json({
      success: false,
      message: error.message,
    });

  } finally {
    await session.endSession();
  }
};

// UPDATE BILL
const updateBill = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID",
      });
    }

    const {
      items,
      billNumber,
      date,
      customerName = "",
      customerMobile = "",
      discount = 0,
      paidAmount,
      gstRate = 0,
      placeOfSupply = "Andhra Pradesh",
    } = req.body;

    const manualBillNumber = String(billNumber || "").trim();

    if (!manualBillNumber) {
      return res.status(400).json({
        success: false,
        message: "Please enter a bill number",
      });
    }

    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid bill date",
      });
    }

    const billDate = new Date(`${date}T00:00:00.000Z`);

    if (
      Number.isNaN(billDate.getTime()) ||
      billDate.toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill date",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please add at least one product",
      });
    }

    const discountValue = Number(discount);
    const gstValue = Number(gstRate);

    if (!Number.isFinite(discountValue) || discountValue < 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid discount amount",
      });
    }

    if (!Number.isFinite(gstValue) || gstValue < 0 || gstValue > 100) {
      return res.status(400).json({
        success: false,
        message: "GST rate must be between 0 and 100",
      });
    }

    let updatedSale;

    await session.withTransaction(async () => {
      const sale = await Sale.findById(id).session(session);

      if (!sale) {
        throw new Error("Bill not found");
      }

      const duplicateBill = await Sale.findOne({
        billNumber: manualBillNumber,
        _id: { $ne: id },
      }).session(session);

      if (duplicateBill) {
        const error = new Error(
          "This bill number already exists. Please enter a unique bill number."
        );

        error.statusCode = 409;
        throw error;
      }

      // 1. Restore quantities from the original bill.
      for (const oldItem of sale.items) {
        const product = await Product.findById(oldItem.productId).session(session);

        if (!product) {
          throw new Error(
            `Cannot restore stock: product "${oldItem.productName}" was not found`
          );
        }

        if (oldItem.sizeId) {
          const size = product.sizes.id(oldItem.sizeId);

          if (!size) {
            throw new Error(
              `Cannot restore stock: Size/Type "${oldItem.sizeName}" was not found`
            );
          }

          size.quantity += oldItem.quantity;
        } else if (oldItem.variantId) {
          const variant = product.variants.id(oldItem.variantId);

          if (!variant) {
            throw new Error(
              `Cannot restore stock: variant "${oldItem.variantName}" was not found`
            );
          }

          variant.quantity += oldItem.quantity;
        } else {
          product.quantity += oldItem.quantity;
        }

        await product.save({ session });
      }

      let subtotal = 0;
      let totalItems = 0;
      let totalProfit = 0;
      const billItems = [];

      for (const item of items) {
        const { productId, variantId, quantity, sellingPrice } = item;

        if (
          !mongoose.Types.ObjectId.isValid(productId) ||
          !Number.isInteger(Number(quantity)) ||
          Number(quantity) <= 0
        ) {
          throw new Error("Invalid product or quantity");
        }

        const qty = Number(quantity);

        const product = await Product.findById(productId).session(session);

        if (!product) {
          throw new Error("Product not found");
        }

        let variant = null;
        let size = null;
        let availableStock = 0;
        let variantName = "";
        let sizeName = "";
        let color = "";
        let mrp = Number(product.mrp || 0);
        let purchasePrice = Number(product.purchasePrice || 0);

        if (product.sizes && product.sizes.length > 0) {
          const { sizeId } = item;

          if (!sizeId || !mongoose.Types.ObjectId.isValid(sizeId)) {
            throw new Error("Please select a valid Size/Type");
          }

          size = product.sizes.id(sizeId);

          if (!size) {
            throw new Error("Selected Size/Type not found");
          }

          availableStock = Number(size.quantity || 0);

          if (availableStock < qty) {
            throw new Error(
              `Insufficient stock for ${product.name}. Available: ${availableStock}`
            );
          }

          size.quantity -= qty;

          sizeName = size.sizeName || size.name || "";
          variantName = sizeName;

          mrp = Number(size.mrp ?? product.mrp ?? 0);
          purchasePrice = Number(
            size.purchasePrice ?? product.purchasePrice ?? 0
          );
        } else if (product.variants && product.variants.length > 0) {
          if (!variantId || !mongoose.Types.ObjectId.isValid(variantId)) {
            throw new Error("Please select a valid product variant");
          }

          variant = product.variants.id(variantId);

          if (!variant) {
            throw new Error("Selected variant not found");
          }

          availableStock = Number(variant.quantity || 0);

          if (availableStock < qty) {
            throw new Error(
              `Insufficient stock for ${product.name}. Available: ${availableStock}`
            );
          }

          variant.quantity -= qty;

          variantName = variant.name || "";
          color = variant.color || "";

          mrp = Number(variant.mrp ?? product.mrp ?? 0);
          purchasePrice = Number(
            variant.purchasePrice ?? product.purchasePrice ?? 0
          );
        } else {
          availableStock = Number(product.quantity || 0);

          if (availableStock < qty) {
            throw new Error(
              `Insufficient stock for ${product.name}. Available: ${availableStock}`
            );
          }

          product.quantity -= qty;
        }

        const price = Number(sellingPrice);

        // SELLING PRICE: ZERO IS ALLOWED
        if (!Number.isFinite(price) || price < 0) {
          throw new Error(
            `Invalid selling price for ${product.name}. Price cannot be negative.`
          );
        }

        const totalAmount = Number((price * qty).toFixed(2));
        const profit = Number(
          ((price - purchasePrice) * qty).toFixed(2)
        );

        subtotal += totalAmount;
        totalItems += qty;
        totalProfit += profit;

        billItems.push({
          productId: product._id,
          productName: product.name,
          category: product.category || "",
          sizeId: size?._id || null,
          sizeName,
          variantId: variant?._id || null,
          variantName,
          color,
          warranty: product.warranty || "",
          quantity: qty,
          mrp,
          purchasePrice,
          sellingPrice: price,
          totalAmount,
          profit,
          availableStock: Math.max(0, availableStock - qty),
        });

        await product.save({ session });
      }

      subtotal = Number(subtotal.toFixed(2));

      if (discountValue > subtotal) {
        throw new Error("Discount cannot be greater than subtotal");
      }

      const taxableAmount = Number(
        Math.max(0, subtotal - discountValue).toFixed(2)
      );

      const gstTotal = Number(
        (taxableAmount * gstValue / 100).toFixed(2)
      );

      const cgstAmount = Number((gstTotal / 2).toFixed(2));
      const sgstAmount = Number((gstTotal - cgstAmount).toFixed(2));

      const grandTotal = Number(
        (taxableAmount + gstTotal).toFixed(2)
      );

      const requestedPaid =
        paidAmount === undefined
          ? Number(sale.paidAmount || 0)
          : Number(paidAmount);

      if (!Number.isFinite(requestedPaid) || requestedPaid < 0) {
        throw new Error("Invalid paid amount");
      }

      if (requestedPaid > grandTotal + 0.009) {
        throw new Error(
          "Paid amount cannot be greater than bill total"
        );
      }

      // Keep payment history consistent when the bill amount changes.
      const paymentEntries = sale.payments.map((payment) => ({
        amount: Number(payment.amount || 0),
        note: payment.note || "",
        date: payment.date || new Date(),
      }));

      const previousPaid = Number(sale.paidAmount || 0);
      const difference = Number(
        (previousPaid - requestedPaid).toFixed(2)
      );

      if (difference > 0.009) {
        let amountToReduce = difference;

        for (
          let index = paymentEntries.length - 1;
          index >= 0 && amountToReduce > 0.009;
          index--
        ) {
          const reduction = Math.min(
            paymentEntries[index].amount,
            amountToReduce
          );

          paymentEntries[index].amount = Number(
            (paymentEntries[index].amount - reduction).toFixed(2)
          );

          amountToReduce = Number(
            (amountToReduce - reduction).toFixed(2)
          );

          if (paymentEntries[index].amount <= 0.009) {
            paymentEntries.splice(index, 1);
          }
        }
      }

      const balanceDue = Number((grandTotal - requestedPaid).toFixed(2));

      sale.billNumber = manualBillNumber;
      sale.customerName = String(customerName || "").trim();
      sale.customerMobile = String(customerMobile || "").trim();
      sale.items = billItems;
      sale.totalItems = totalItems;
      sale.subtotal = Number(subtotal.toFixed(2));
      sale.discount = discountValue;
      sale.gstRate = gstValue;
      sale.taxableAmount = Number(taxableAmount.toFixed(2));
      sale.cgstAmount = Number(cgstAmount.toFixed(2));
      sale.sgstAmount = Number(sgstAmount.toFixed(2));

      // IGST is zero here, matching createBill.
      sale.igstAmount = 0;

      sale.placeOfSupply = placeOfSupply;
      sale.grandTotal = grandTotal;
      sale.paidAmount = requestedPaid;
      sale.balanceDue = balanceDue;
      sale.paymentStatus = balanceDue <= 0.009 ? "Paid" : "Partial";
      sale.payments = paymentEntries;

      // BILL DISCOUNT DEDUCTED FROM TOTAL PROFIT
      sale.totalProfit = Number((totalProfit - discountValue).toFixed(2));

      sale.date = billDate;

      await sale.save({ session });
      updatedSale = sale;
    });

    return res.status(200).json({
      success: true,
      message: "Bill updated successfully",
      sale: updatedSale,
    });

  } catch (error) {
    const statusCode = error.statusCode || (
      error.code === 11000 ? 409 :
      error.message === "Bill not found" ? 404 : 400
    );

    return res.status(statusCode).json({
      success: false,
      message: error.message,
    });

  } finally {
    await session.endSession();
  }
};

// ADD CUSTOMER PAYMENT
const addPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, note = "" } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID",
      });
    }

    const paymentAmount = Number(amount);

    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid payment amount",
      });
    }

    const sale = await Sale.findById(id);

    if (!sale) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    // Calculate pending balance from actual bill total and paid amount
    const grandTotal = Number(sale.grandTotal || 0);
    const currentPaidAmount = Number(sale.paidAmount || 0);

    const currentBalanceDue = Number(
      Math.max(0, grandTotal - currentPaidAmount).toFixed(2)
    );

    if (paymentAmount > currentBalanceDue + 0.009) {
      return res.status(400).json({
        success: false,
        message: `Maximum pending amount is ₹${currentBalanceDue}`,
      });
    }

    const newPaidAmount = Number(
      (currentPaidAmount + paymentAmount).toFixed(2)
    );

    const newBalanceDue = Number(
      Math.max(0, grandTotal - newPaidAmount).toFixed(2)
    );

    sale.payments.push({
      amount: paymentAmount,
      note,
      date: new Date(),
    });

    sale.paidAmount = newPaidAmount;
    sale.balanceDue = newBalanceDue;

    sale.paymentStatus =
      newBalanceDue <= 0.009 ? "Paid" : "Partial";

    await sale.save();

    return res.status(200).json({
      success: true,
      message: "Payment added successfully",
      sale,
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// PERMANENTLY DELETE BILL. Deliberately does not modify product stock.
const deleteBill = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID",
      });
    }

    const deletedSale = await Sale.findByIdAndDelete(id);

    if (!deletedSale) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    // Payment history is embedded in the Sale document, so it is removed with the bill.
    // Product stock is intentionally left unchanged.
    return res.status(200).json({
      success: true,
      message: "Bill permanently deleted. Stock quantity was not changed.",
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


module.exports = {
  deleteBill,
  getSales,
  getSaleById,
  createBill,
  updateBill,
  addPayment,
};
