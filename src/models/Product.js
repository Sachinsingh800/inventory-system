const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    // Dynamic attributes defined by category.metaFields
    attributes: {
      type: Object,
      required: true,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

const productCollection = process.env.INVENTORY_PRODUCT_COLLECTION || 'products';
if (!['products', 'inventory_products'].includes(productCollection)) {
  throw new Error('Use products or inventory_products for INVENTORY_PRODUCT_COLLECTION.');
}

module.exports = mongoose.model('Product', productSchema, productCollection);