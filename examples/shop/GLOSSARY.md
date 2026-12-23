# Shop

Covers a customer's purchase from placing the order to payment and refund.

## Ordering

**Order**:
One purchase made by a customer.
_Avoid_: purchase slip, deal

**OrderLine**:
One product in an Order, with its quantity.
_Avoid_: item

**ShippingAddress**:
Where the Order is delivered, fixed when it is placed. Later changes to the customer's address book do not affect it.

**OrderStatus**:
How far the Order has progressed.
- Unpaid: placed, not paid yet
- Paid: money received
- Closed: cancelled or not paid in time, final

## After-sales

**Refund**:
A customer's request to get the money for a paid Order back, together with its outcome.
_Avoid_: return (a return sends the product back, not always the money)

**RefundStatus**:
How far the Refund has progressed.
- Requested: waiting for customer service
- Refunded: money returned, final
- Closed: withdrawn by the customer or rejected, final

**RefundReason**:
Why the customer wants the money back.
- Defective: the product is damaged or does not work
- WrongItem: a different product arrived
- ChangedMind: nothing wrong with the product

**RefundIssued**:
Published after a Refund succeeds, so that warehouse and accounting can update their own data.
